// app/features/suppliers/client-types.ts

export type ProductCondition = "new" | "imported" | "used";
export type ProductCategory =
  | "laptop"
  | "desktop"
  | "monitor"
  | "accessory"
  | "tablet"
  | "printer"
  | "networking"
  | "storage"
  | "other";

export const CONDITION_LABELS: Record<ProductCondition, string> = {
  new: "جديد",
  imported: "مستورد",
  used: "مستعمل",
};

export const CONDITION_COLORS: Record<ProductCondition, string> = {
  new: "text-emerald-500 bg-emerald-500/10",
  imported: "text-blue-500 bg-blue-500/10",
  used: "text-amber-500 bg-amber-500/10",
};

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  laptop: "لاب توب",
  desktop: "كمبيوتر مكتبي",
  monitor: "شاشة",
  accessory: "اكسسوار",
  tablet: "تابلت",
  printer: "طابعة",
  networking: "شبكات",
  storage: "وحدة تخزين",
  other: "أخرى",
};

export const CATEGORY_ICONS: Record<ProductCategory, string> = {
  laptop: "💻",
  desktop: "🖥️",
  monitor: "🖵",
  accessory: "🔌",
  tablet: "📱",
  printer: "🖨️",
  networking: "📡",
  storage: "💾",
  other: "📦",
};

/**
 * Per-category labels for the reusable spec fields.
 * null = hide that field for this category.
 */
export interface CategorySpecConfig {
  cpu: string | null;        // maps to cpu field
  ram: string | null;        // maps to ram field
  storage: string | null;    // maps to storage field
  screenSize: string | null; // maps to screenSize field
  gpu: string | null;        // maps to gpu field
  // placeholders
  cpuPlaceholder?: string;
  ramPlaceholder?: string;
  storagePlaceholder?: string;
  screenSizePlaceholder?: string;
  gpuPlaceholder?: string;
  namePlaceholder?: string;
}

export const CATEGORY_SPEC_CONFIG: Record<ProductCategory, CategorySpecConfig> = {
  laptop: {
    cpu: "المعالج (CPU)",
    ram: "الرام (RAM)",
    storage: "التخزين",
    screenSize: "حجم الشاشة",
    gpu: "كارت الشاشة",
    cpuPlaceholder: "i7-12th / Ryzen 7",
    ramPlaceholder: "16GB DDR4",
    storagePlaceholder: "512GB SSD",
    screenSizePlaceholder: '15.6"',
    gpuPlaceholder: "RTX 4060 / Intel Iris Xe",
    namePlaceholder: "Dell XPS 15 / MacBook Pro M3",
  },
  desktop: {
    cpu: "المعالج (CPU)",
    ram: "الرام (RAM)",
    storage: "التخزين",
    screenSize: null,
    gpu: "كارت الشاشة",
    cpuPlaceholder: "i9-13900K / Ryzen 9",
    ramPlaceholder: "32GB DDR5",
    storagePlaceholder: "1TB NVMe + 2TB HDD",
    gpuPlaceholder: "RTX 4070 Ti / RX 7900",
    namePlaceholder: "Gaming PC / Workstation",
  },
  monitor: {
    cpu: null,
    ram: null,
    storage: null,
    screenSize: "حجم الشاشة",
    gpu: "نوع الباكج (Panel)",
    screenSizePlaceholder: '27" 4K 144Hz',
    gpuPlaceholder: "IPS / VA / TN / OLED",
    namePlaceholder: 'Samsung 27" 4K / LG UltraWide',
  },
  accessory: {
    cpu: null,
    ram: null,
    storage: null,
    screenSize: null,
    gpu: null,
    namePlaceholder: "ماوس / كيبورد / هيدفون / كابل",
  },
  tablet: {
    cpu: "المعالج",
    ram: "الرام",
    storage: "التخزين",
    screenSize: "حجم الشاشة",
    gpu: null,
    cpuPlaceholder: "Apple M2 / Snapdragon 8",
    ramPlaceholder: "8GB",
    storagePlaceholder: "256GB",
    screenSizePlaceholder: '11"',
    namePlaceholder: "iPad Pro / Samsung Galaxy Tab",
  },
  printer: {
    cpu: null,
    ram: null,
    storage: null,
    screenSize: null,
    gpu: "نوع الطباعة",
    gpuPlaceholder: "Laser / Inkjet / Thermal",
    namePlaceholder: "HP LaserJet / Epson L3150",
  },
  networking: {
    cpu: null,
    ram: null,
    storage: null,
    screenSize: null,
    gpu: "المعيار / السرعة",
    gpuPlaceholder: "WiFi 6 / 1Gbps",
    namePlaceholder: "Router / Switch / Access Point",
  },
  storage: {
    cpu: null,
    ram: null,
    storage: "السعة",
    screenSize: null,
    gpu: "النوع / الواجهة",
    storagePlaceholder: "2TB",
    gpuPlaceholder: "NVMe / SATA / USB 3.2",
    namePlaceholder: "SSD Samsung 970 / HDD Seagate",
  },
  other: {
    cpu: "مواصفة 1",
    ram: "مواصفة 2",
    storage: "مواصفة 3",
    screenSize: "مواصفة 4",
    gpu: "مواصفة 5",
    namePlaceholder: "اسم المنتج",
  },
};

export interface ClientPriceEntry {
  price: number;
  date: string;
}

export interface ClientSupplierProduct {
  _id: string;
  supplierId: string;
  name: string;
  category?: ProductCategory;
  cpu?: string;
  ram?: string;
  storage?: string;
  screenSize?: string;
  gpu?: string;
  condition?: ProductCondition;
  specs?: string;
  price: number;
  /** Not sent in the suppliers list (/api/suppliers) for performance; available in supplier details. */
  priceHistory?: ClientPriceEntry[];
  isAvailable: boolean;
  notes?: string;
  rawText?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientSupplier {
  _id: string;
  code: string;
  name: string;
  phones: string[];
  address?: string;
  website?: string;
  facebook?: string;
  notes?: string;
  isActive: boolean;
  productsCount: number;
  /** Attached by /api/suppliers to support searching products */
  products?: ClientSupplierProduct[];
  createdAt: string;
  updatedAt: string;
}

export interface ClientSupplierDetail extends ClientSupplier {
  products: ClientSupplierProduct[];
}
