import { Types } from "mongoose";
export type ProductCondition = "new" | "imported" | "used";
export type ProductCategory =
  | "laptop" | "desktop" | "monitor" | "accessory"
  | "tablet" | "printer" | "networking" | "storage" | "other";
export interface ISupplier {
    _id: Types.ObjectId; code: string; name: string; nameKey: string;
    phones: string[]; address?: string; website?: string; facebook?: string; notes?: string; isActive: boolean;
    createdAt: Date; updatedAt: Date;
}
export interface IPriceEntry { price: number; date: Date }
export interface ISupplierProduct {
    _id: Types.ObjectId; supplierId: Types.ObjectId; name: string;
    category?: ProductCategory;
    cpu?: string; ram?: string; storage?: string;
    screenSize?: string; gpu?: string;
    condition?: ProductCondition;
    specs?: string; price: number; priceHistory: IPriceEntry[];
    isAvailable: boolean; notes?: string; rawText?: string; createdAt: Date; updatedAt: Date;
}
