import { createDatabaseAdapters, getClientIp, readWorkerConfig } from "../infrastructure/cloudflare/worker-adapters.js";
import { createCryptographyAdapter } from "../infrastructure/security/cryptography-adapter.js";
import { createSessionAdapter } from "../infrastructure/security/session-adapter.js";
import { createNeonCustomerRepository } from "../infrastructure/persistence/neon/customer-repository.js";
import { createNeonTransactionRepository } from "../infrastructure/persistence/neon/transaction-repository.js";
import { createNeonVoucherRepository } from "../infrastructure/persistence/neon/voucher-repository.js";
import { makeRegisterCustomerUseCase } from "../application/use-cases/register-customer.js";
import { makeLoginCustomerUseCase } from "../application/use-cases/login-customer.js";
import { makeEarnPointsUseCase } from "../application/use-cases/earn-points.js";
import { makeRedeemPointsUseCase } from "../application/use-cases/redeem-points.js";
import { makeRefundTransactionUseCase } from "../application/use-cases/refund-transaction.js";
import { makeCreateSaleInvoiceUseCase } from "../application/use-cases/create-sale-invoice.js";
import { makeManageVoucherUseCase } from "../application/use-cases/manage-voucher.js";
import { ensureCustomerQr } from "../qr.js";

/**
 * Composition root container wiring infrastructure adapters into
 * application use cases for a single Worker request.
 */
export function createContainer(env) {
  const config = readWorkerConfig(env);
  const { sql, txRunner, unitOfWork, query } = createDatabaseAdapters(config.databaseUrl);
  const cryptoAdapter = createCryptographyAdapter();
  const sessions = createSessionAdapter(sql, env);

  const customerRepository = createNeonCustomerRepository(query);
  const transactionRepository = createNeonTransactionRepository(query);
  const voucherRepository = createNeonVoucherRepository(query);

  const useCases = {
    registerCustomer: makeRegisterCustomerUseCase({
      unitOfWork,
      passwordHasher: cryptoAdapter,
      qrTokenGenerator: cryptoAdapter.qrToken,
    }),
    loginCustomer: makeLoginCustomerUseCase({
      customerRepository,
      passwordVerifier: cryptoAdapter,
      rateLimiter: {
        reserve: sessions.customer.reservePinAttempt,
        release: sessions.customer.releasePinAttempt,
      },
      qrEnsurer: (customerId, actorRole) => ensureCustomerQr(txRunner, customerId, actorRole),
    }),
    earnPoints: makeEarnPointsUseCase({ unitOfWork }),
    redeemPoints: makeRedeemPointsUseCase({
      unitOfWork,
      idGenerator: cryptoAdapter,
      voucherCodeGenerator: cryptoAdapter.voucherCode,
    }),
    refundTransaction: makeRefundTransactionUseCase({
      unitOfWork,
      idGenerator: cryptoAdapter,
    }),
    createSaleInvoice: makeCreateSaleInvoiceUseCase({
      unitOfWork,
      idGenerator: cryptoAdapter,
    }),
    manageVoucher: makeManageVoucherUseCase({
      voucherRepository,
      idGenerator: cryptoAdapter,
    }),
  };

  return {
    config,
    env,
    sql,
    txRunner,
    unitOfWork,
    crypto: cryptoAdapter,
    sessions,
    repositories: {
      customers: customerRepository,
      transactions: transactionRepository,
      vouchers: voucherRepository,
    },
    useCases,
    getClientIp,
  };
}
