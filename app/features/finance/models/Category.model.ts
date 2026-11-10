// features/finance/models/Category.model.ts

import mongoose, { Schema, Model } from "mongoose";
import { ICategory } from "../types";

const CategorySchema = new Schema<ICategory>(
  {
    name: {
      type: String,
      required: [true, "Category name is required"],
      trim: true,
      unique: true,
    },
    // Trade vs personal — drives the scope of transactions using this category.
    scope: {
      type: String,
      enum: ["business", "personal"],
      default: "personal",
    },
  },
  { timestamps: true }
);

const Category: Model<ICategory> =
  mongoose.models.Category ??
  mongoose.model<ICategory>("Category", CategorySchema);

export default Category;
