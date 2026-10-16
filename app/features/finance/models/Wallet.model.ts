// features/finance/models/Wallet.model.ts

import mongoose, { Schema, Model } from "mongoose";
import { IWallet } from "../types";

const WalletSchema = new Schema<IWallet>(
  {
    name: {
      type: String,
      required: [true, "Wallet name is required"],
      trim: true,
    },
    type: {
      type: String,
      enum: ["cash", "bank", "digital"],
      required: [true, "Wallet type is required"],
    },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
    },
    // balance: {
    //   type: Number,
    //   default: 0,
    //   description: "Cached balance snapshot. Keep aligned via syncWalletCachedBalance().",
    // },
  },
  { timestamps: true }
);

// summary route fetches active wallets only → fast filter on status
WalletSchema.index({ status: 1 });
// wallets list sorted by creation time
WalletSchema.index({ createdAt: 1 });

// Prevent model re-registration during Next.js hot reload
const Wallet: Model<IWallet> =
  mongoose.models.Wallet ?? mongoose.model<IWallet>("Wallet", WalletSchema);

export default Wallet;
