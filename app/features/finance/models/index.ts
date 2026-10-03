// features/finance/models/index.ts
// Central export for all finance Mongoose models.
// Always import models from here to ensure they are registered before use.

export { default as Wallet } from "./Wallet.model";
export { default as Category } from "./Category.model";
export { default as FinancePerson } from "./FinancePerson.model";
export { default as Product } from "./Product.model";
export { default as Transaction } from "./Transaction.model";
