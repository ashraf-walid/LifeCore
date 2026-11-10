// features/finance/models/Product.model.ts
// Represents any purchasable/sellable asset: goods, merchandise, gold, etc.
// Gold is treated as a product (e.g. name: "ذهب 21 عيار", quantity in grams).

import mongoose, { Schema, Model } from "mongoose";
import { IProduct } from "../types";

const ProductSchema = new Schema<IProduct>(
  {
    name: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
    },
    purchasePrice: {
      type: Number,
      required: [true, "Purchase price is required"],
      min: [0, "Purchase price cannot be negative"],
    },
    // trading = goods (default); reserve = gold/savings kept aside.
    role: {
      type: String,
      enum: ["trading", "reserve"],
      default: "trading",
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true }
);

// products list sorted alphabetically
ProductSchema.index({ name: 1 });

const Product: Model<IProduct> =
  mongoose.models.Product ?? mongoose.model<IProduct>("Product", ProductSchema);

export default Product;
