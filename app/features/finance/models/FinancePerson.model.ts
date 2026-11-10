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
    // Classifies the person's balance: trade → receivables/payables,
    // personal → liabilities, mixed → reported separately.
    accountType: {
      type: String,
      enum: ["trade", "personal", "mixed"],
      default: "personal",
    },
    /** Optional recurring installment plan — drives overdue calculations */
    installment: {
      type: new Schema(
        {
          amount:    { type: Number, required: true, min: [1, "Installment amount must be at least 1"] },
          dueDay:    { type: Number, required: true, min: [1, "dueDay min 1"], max: [31, "dueDay max 31"] },
          startDate: { type: Date,   required: true },
        },
        { _id: false }
      ),
      required: false,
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
