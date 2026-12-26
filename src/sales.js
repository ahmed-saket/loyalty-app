import { createRepositoryUnitOfWork } from "./infrastructure/persistence/neon/postgres-unit-of-work.js";
import { generateUuid } from "./infrastructure/security/cryptography-adapter.js";
import { makeCreateSaleInvoiceUseCase } from "./application/use-cases/create-sale-invoice.js";

/**
 * Compatibility facade preserving `createSaleInvoice(txRunner, params)` while
 * delegating orchestration to the application use case and Neon repositories.
 */
const idGenerator = { uuid: generateUuid };

export async function createSaleInvoice(txRunner, params) {
  const useCase = makeCreateSaleInvoiceUseCase({
    unitOfWork: createRepositoryUnitOfWork(txRunner),
    idGenerator,
  });
  return useCase(params);
}
