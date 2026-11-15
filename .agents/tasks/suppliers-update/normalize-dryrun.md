# تقرير التنظيف الجاف (dry-run) — مسار `/api/suppliers/normalize?dryRun=1`

> ⚠️ هذا تشغيل **جاف فقط**. لم تُكتب أي تغييرات في قاعدة البيانات. الانتظار لموافقتك قبل التطبيق الفعلي.

**الملخص:**

| المؤشر | القيمة |
|---|---|
| إجمالي المنتجات | 62 |
| ستتغيّر | 51 |
| مجموعات مفاتيح مكررة (ستُدمج دون قصد) | 0 |
| منتجات ذات مفاتيح مكررة | 0 |

**أمثلة على التغييرات (قبل ← بعد):**

```
cpu: Core i5 7th ← i5 7th
storage: 1000GB SSD ← 1TB SSD
screenSize: 17" بوصة ← 17"
cpu: Core i7 7th ← i7 7th
cpu: Core i3 10th ← i3 10th
cpu: Core i5 6th ← i5 6th
storage: 1000GB SSD ← 1TB SSD
storage: 1000GB SSD ← 1TB SSD
screenSize: 17" بوصة تاتش سكرين بيلف 360 ← 17" تاتش سكرين بيلف 360
screenSize: 15.6" بوصة Full HD ← 15.6" Full HD
screenSize: 15.6" بوصة HD ← 15.6" HD
```

**القواعد المطبَّقة في هذا التشغيل:**
- `normalizeCpu`: حذف بادئة `Intel Core` / `Core` → `Core i5 7th` تصير `i5 7th`
- `normalizeStorage`: `1000GB` (ونطاق 950–1049) و`1024GB` → `1TB`؛ `2000GB` (1950–2049) → `2TB`
- `normalizeScreenSize`: المقاس بين 7 و100 فقط؛ حذف كلمات `بوصة|inch|إنش|انش` بعد الرقم مع الإبقاء على باقي النص

**التغييرات المقترحة الكاملة (51 منتجاً):**

```
• Dell 5759 / 5568          cpu: → i5 7th | screenSize: → 17"
• Dell 3569                 cpu: → i7 7th | storage: → 1TB SSD | screenSize: → 17" تاتش سكرين بيلف 360
• Hp Gold New               cpu: → i3 10th | screenSize: → 15.6" Full HD
• Dell 5570                 cpu: → i5 6th | screenSize: → 15.6" HD
• Dell XPS Touch            cpu: → i7 7th
• Dell Precision 3510       cpu: → i7 HQ 6th
• Hp ZBook 14 G6            cpu: → i5 8th | screenSize: → 14.5" Full HD
• Dell Precision 4K 5530    cpu: → i7 8th H
• Dell Precision 5570       cpu: → i7 6th
• Dell Vostro 5490/5590 — خيار 1   cpu: → i7 H 10th
• Dell Vostro 5490/5590 — خيار 2   cpu: → i7 H 10th
• Dell 4500                 cpu: → i7
• Dell 6420 — خيار 1        cpu: → i5 / Core i3 | screenSize: → 15.6" Full HD / 14.5
• Dell 6420 — خيار 2        cpu: → i5 / Core i3 | screenSize: → 15.6" Full HD / 14.5
• Dell 5550 Touch 4K — خيار 1   cpu: → i7 10th H
• Dell 5550 Touch 4K — خيار 2   cpu: → i7 10th H
• Hp EliteBook 8460        cpu: → i5
• Hp ZBook Power G7        cpu: → i7 10th H
• Dell 5570/5580/7470/5480 — خيار 1   cpu: → i7 HQ 7th
• Dell 5570/5580/7470/5480 — خيار 2   cpu: → i7 HQ 7th
• Hp ZBook G2              cpu: → i7 5th
• Dell Precision 5550 — خيار 1   cpu: → i7 10th | storage: → 1TB SSD
• Dell Precision 5550 — خيار 2   cpu: → i7 10th | storage: → 1TB SSD
• Hp X360 11 G6           cpu: → i3 10th
• Lenovo X13              cpu: → i5 10th
• Dell Precision M4800 / M6700   cpu: → i7 4th
• Dell Precision 7550     cpu: → i7 H 10th
• Lenovo Yoga            cpu: → i7 7th
• Lenovo IdeaPad         screenSize: → 15.6" Full HD
• Hp 840 G4 — خيار 1     cpu: → i5 7th
• Hp 840 G4 — خيار 2     cpu: → i5 7th
• Dell 5580/3510 — خيار 1   cpu: → i7 7th | screenSize: → 15.6" Full HD
• Dell 5580/3510 — خيار 2   cpu: → i7 7th | screenSize: → 15.6" Full HD
• Hp الجيل السادس — خيار 1   cpu: → Intel 6th
• Hp الجيل السادس — خيار 2   cpu: → Intel 6th
• Dell 7570/7470         cpu: → i7 6th
• Toshiba Satellite     cpu: → i5 6th
• Lenovo ThinkPad       cpu: → i5 6th
• Dell 5400/5490        cpu: → i5 7th
• HP 640 G3            cpu: → i5 7th
• Lenovo 8 inch        screenSize: → 8"
• فريم ليس 25 HD       screenSize: → 25" HD
• LED 32 Full HD       screenSize: → 32" Full HD
• LED 43 Full HD — خيار 1   screenSize: → 43" Full HD
• LED 43 Full HD — خيار 2   screenSize: → 43" Full HD
• Dell Latitude 7430 2in1   cpu: → i7 12th | screenSize: → 14" FHD تاتش سكرين X360 IPS
• Dell Precision 7770      cpu: → i7 12850HX | screenSize: → 17.3" FHD
• Lenovo Yoga L13 Gen 2   cpu: → i5 11th
• Dell Precision 3541      cpu: → i7 9850H
• Dell Precision 7670      cpu: → i9 12950HX | screenSize: → 16" FHD
• Dell Precision 7680      cpu: → i7 13850HX | screenSize: → 16" FHD
```

**ملاحظات:**
- لا توجد مفاتيح مكررة بعد التوحيد (0 مجموعات)، أي لا يوجد خطر دمج منتجات مختلفة في سجل واحد.
- بعض الحقول تركت كما هي لأن التوحيد لا يلمس الاسم/السعر/`priceHistory`.
- للتطبيق الفعلي: شغّل `POST /api/suppliers/normalize` (دون `dryRun`) عبر الخادم بعد الموافقة.
