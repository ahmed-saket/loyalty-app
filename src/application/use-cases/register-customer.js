import { assertUnitOfWork } from "../ports/unit-of-work.js";
import { ConflictError, ValidationError } from "../../domain/errors/domain-error.js";
import {
  normalizePhone,
  phoneCandidates,
  isValidPhone,
  isValidEmail,
  isValidDob,
  normalizeCustomerPin,
  isCustomerPinValid,
} from "../../domain/entities/customer.js";
import { DEFAULT_TIER, determineTier } from "../../domain/policies/tier-policy.js";
import {
  JANUARY_2027_REGISTRATION_BONUS_POINTS,
  isJanuary2027RegistrationBonusEligible,
} from "../../domain/policies/loyalty-policy.js";

/**
 * Use case: self-service customer registration with 6-digit PIN,
 * duplicate phone protection, QR issuance, and promotional bonus handling.
 */
export function makeRegisterCustomerUseCase({
  unitOfWork,
  passwordHasher,
  qrTokenGenerator,
}) {
  assertUnitOfWork(unitOfWork);
  if (!passwordHasher || typeof passwordHasher.hashPin !== "function") {
    throw new Error("A passwordHasher implementing hashPin() is required.");
  }
  if (typeof qrTokenGenerator !== "function") {
    throw new Error("A qrTokenGenerator function is required.");
  }

  return async function registerCustomer({
    fullName,
    rawPhone,
    email,
    dateOfBirth,
    pin,
    pinConfirmation,
    acceptTerms = true,
  }) {
    const cleanName = String(fullName || "").trim();
    const phone = normalizePhone(rawPhone);
    const cleanEmail = String(email || "").trim().toLowerCase() || null;
    const dobRaw = String(dateOfBirth || "").trim() || null;
    const normalizedPin = normalizeCustomerPin(pin);
    const normalizedConfirm = normalizeCustomerPin(pinConfirmation);
    const acceptedTerms = acceptTerms === undefined ? true : Boolean(acceptTerms);

    if (!cleanName || cleanName.length < 2 || !isValidPhone(phone)) {
      throw new ValidationError("الاسم الكامل ورقم الهاتف الصحيح مطلوبان.");
    }
    if (!isValidEmail(cleanEmail)) {
      throw new ValidationError("صيغة البريد الإلكتروني غير صحيحة.");
    }
    if (!isValidDob(dobRaw)) {
      throw new ValidationError("تاريخ الميلاد غير صحيح.");
    }
    if (!isCustomerPinValid(normalizedPin) || normalizedPin !== normalizedConfirm) {
      throw new ValidationError("أنشئ رمز PIN من 6 أرقام وأعد إدخاله بصورة متطابقة.");
    }
    if (!acceptedTerms) {
      throw new ValidationError("يرجى الموافقة على سياسة الخصوصية وشروط برنامج الولاء.");
    }

    const { saltHex, hashHex } = await passwordHasher.hashPin(normalizedPin);
    const candidates = phoneCandidates(phone);

    return unitOfWork.run(async ({ customers, transactions }) => {
      const matches = await customers.findByPhonesForUpdate(candidates);
      if (matches.length > 1) {
        throw new ConflictError("يوجد أكثر من سجل لهذا الرقم بصيغ مختلفة. يرجى مراجعتها يدوياً قبل التسجيل.");
      }
      if (matches.length === 1) {
        throw new ConflictError("هذا الرقم مسجل مسبقاً. سجّل الدخول باستخدام PIN أو اطلب رمز تفعيل آمن من الكاشير.");
      }

      const qrToken = qrTokenGenerator();
      const inserted = await customers.insertCustomer({
        fullName: cleanName,
        phone,
        email: cleanEmail,
        dateOfBirth: dobRaw,
        tier: DEFAULT_TIER,
        qrToken,
        pinHash: hashHex,
        pinSalt: saltHex,
        pinVersion: "PBKDF2-SHA256-100000-v1",
      });
      if (!inserted) {
        throw new ConflictError("هذا الرقم مسجل مسبقاً. استخدم تسجيل الدخول بدلاً من إنشاء سجل جديد.");
      }

      let customer = inserted;
      await customers.recordQrHistory({
        customerId: customer.id,
        qrToken,
        action: "CREATED",
        actorRole: "SELF_SERVICE",
      });
      await customers.recordPinAudit({
        customerId: customer.id,
        action: "CREATED",
        actorRole: "CUSTOMER",
      });

      const shopDate = await customers.getShopDate();
      const bonusPoints = isJanuary2027RegistrationBonusEligible(shopDate)
        ? JANUARY_2027_REGISTRATION_BONUS_POINTS
        : 0;
      if (bonusPoints > 0) {
        customer = await customers.addBonusPointsAndTier({
          customerId: customer.id,
          bonusPoints,
          tier: determineTier(bonusPoints),
        });
        await transactions.insertBonus({
          customerId: customer.id,
          pointsDelta: bonusPoints,
          note: "هدية التسجيل لشهر يناير 2027",
          operationId: "REG_JAN_2027_25_" + customer.id,
        });
      }

      return { customer, bonusPoints };
    });
  };
}
