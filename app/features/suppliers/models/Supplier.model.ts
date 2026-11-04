import mongoose, { Schema, Model } from "mongoose";
import { ISupplier } from "../types";

const SupplierSchema = new Schema<ISupplier>(
  {
    code: { type: String, required: true, unique: true, immutable: true },
    name: { type: String, required: [true, "اسم المورد مطلوب"], trim: true },
    nameKey: { type: String, required: true, unique: true },
    phones: { type: [String], default: [] },
    address: { type: String, trim: true },
    website: { type: String, trim: true },
    facebook: { type: String, trim: true },
    notes: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const Supplier: Model<ISupplier> =
  mongoose.models.Supplier ?? mongoose.model<ISupplier>("Supplier", SupplierSchema);
export default Supplier;