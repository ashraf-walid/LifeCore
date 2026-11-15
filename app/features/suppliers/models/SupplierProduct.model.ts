import mongoose, { Schema, Model } from "mongoose";
import { ISupplierProduct } from "../types";

const CATEGORIES = ["laptop", "desktop", "monitor", "accessory", "tablet", "printer", "networking", "storage", "other"];

const SupplierProductSchema = new Schema<ISupplierProduct>(
    {
        supplierId: { type: Schema.Types.ObjectId, ref: "Supplier", required: true, index: true },
        name: { type: String, required: [true, "اسم المنتج مطلوب"], trim: true },
        category: { type: String, enum: CATEGORIES },
        cpu: { type: String, trim: true },
        ram: { type: String, trim: true },
        storage: { type: String, trim: true },
        screenSize: { type: String, trim: true },
        gpu: { type: String, trim: true },
        condition: { type: String, enum: ["new", "imported", "used"] },
        specs: { type: String, trim: true },
        price: { type: Number, required: true, min: [0, "السعر لا يكون سالباً"] },
        priceHistory: {
            type: [new Schema({ price: Number, date: Date }, { _id: false })],
            default: [],
        },
        isAvailable: { type: Boolean, default: true },
        notes: { type: String, trim: true },
        rawText: { type: String, trim: true },
    },
    { timestamps: true }
);
SupplierProductSchema.index({ supplierId: 1, name: 1 });

const SupplierProduct: Model<ISupplierProduct> =
    mongoose.models.SupplierProduct ??
    mongoose.model<ISupplierProduct>("SupplierProduct", SupplierProductSchema);
export default SupplierProduct;
