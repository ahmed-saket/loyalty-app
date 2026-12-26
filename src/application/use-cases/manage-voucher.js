import { ConflictError, ValidationError } from "../../domain/errors/domain-error.js";
import { isUuid, validateVoucherCorrectionReason } from "../../domain/entities/voucher.js";

/**
 * Use case: list customer vouchers or perform an audited manager cancellation
 * of remaining voucher balance.
 */
export function makeManageVoucherUseCase({ voucherRepository, idGenerator }) {
  if (!voucherRepository) throw new Error("voucherRepository is required.");
  if (!idGenerator || typeof idGenerator.uuid !== "function") {
    throw new Error("idGenerator implementing uuid() is required.");
  }

  return {
    async listCustomerVouchers(customerId) {
      return voucherRepository.listByCustomer(customerId);
    },

    async cancelRemainingBalance({ voucherId, reason }) {
      if (!isUuid(voucherId)) {
        throw new ValidationError("معرّف القسيمة غير صالح.");
      }
      const cleanReason = validateVoucherCorrectionReason(reason);
      const cancelled = await voucherRepository.cancelRemainingValueByManager({
        voucherId,
        eventId: idGenerator.uuid(),
        reason: cleanReason,
      });
      if (!cancelled) {
        throw new ConflictError("القسيمة غير موجودة أو لم تعد قابلة للإلغاء. تحقق من سجل أحداثها.");
      }
      return {
        ok: true,
        voucher: cancelled,
        message: "تم إلغاء رصيد القسيمة المتبقي وتسجيل سبب التصحيح.",
      };
    },
  };
}
