// features/finance/models/FinancePerson.model.ts
// "FinancePerson" is used to avoid naming conflict with the existing People feature.
// This entity represents a financial contact whose debt balance is computed
// from their linked Transactions.

import mongoose, { Schema, Model } from "mongoose";
import { IFinancePerson } from "../types";

const FinancePersonSchema = new Schema<IFinancePerson>(
  {
    name: {
      type: String,
      required: [true, "Person name is required"],
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true }
);

// persons list sorted alphabetically
FinancePersonSchema.index({ name: 1 });

const FinancePerson: Model<IFinancePerson> =
  mongoose.models.FinancePerson ??
  mongoose.model<IFinancePerson>("FinancePerson", FinancePersonSchema);

export default FinancePerson;
