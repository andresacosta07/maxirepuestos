import { PrismaClient } from '@prisma/client';
import { normalizeKey, toUpper } from '@maxi/shared';

const prisma = new PrismaClient();

// One category per sheet of the original Excel. [name, SKU prefix]
const CATEGORIES: ReadonlyArray<readonly [string, string]> = [
  ['Amortiguadores', 'AMO'],
  ['Puntas', 'PUN'],
  ['Rótulas', 'ROT'],
  ['Cajas de dirección', 'CAJ'],
  ['Axiales', 'AXI'],
  ['Ejes', 'EJE'],
  ['Terminales', 'TER'],
  ['Cilindros de freno', 'CIL'],
  ['Muñecos (bieletas)', 'MUN'],
  ['Rodamientos', 'ROD'],
  ['Pastillas de freno', 'PAS'],
  ['Soportes amortiguador', 'SOA'],
  ['Discos y campanas', 'DIS'],
  ['Soportes motor', 'SOM'],
  ['Buje tijera', 'BUJ'],
  ['Caucho barra estabilizadora', 'CBE'],
  ['Guardapolvos', 'GUA'],
  ['Topes', 'TOP'],
  ['Líquido de frenos', 'LIQ'],
  ['Grasa', 'GRA'],
  ['Bocín', 'BOC'],
  ['Filtros', 'FIL'],
  ['Correas', 'COR'],
  ['Bandas', 'BAN'],
  ['Bomba de agua', 'BAG'],
  ['Bomba de aceite', 'BAC'],
  ['Bomba de clutch', 'BCL'],
  ['Filtro de aire', 'FAI'],
  ['Kit de distribución', 'KDI'],
  ['Kit de clutch', 'KCL'],
  ['Tapa válvulas', 'TAV'],
];

async function seedCategories(): Promise<void> {
  for (const [name, skuPrefix] of CATEGORIES) {
    await prisma.category.upsert({
      where: { nameKey: normalizeKey(name) },
      update: {},
      create: { name: toUpper(name), nameKey: normalizeKey(name), skuPrefix },
    });
  }
  console.log(`Categorías listas: ${CATEGORIES.length}`);
}

async function seedGlobalPricingRule(): Promise<void> {
  const existing = await prisma.pricingRule.findFirst({ where: { supplierId: null, categoryId: null } });
  if (existing) {
    console.log('Regla de precios global ya existe, no se modifica.');
    return;
  }
  await prisma.pricingRule.create({
    // The general configuration: VAT, rounding and the default margin. (Discounts belong to each supplier.)
    data: { marginPct: 0.45, ivaPct: 0.19, roundingRule: 'NEAREST_1000' },
  });
  console.log('Configuración general de precios creada (utilidad 45 %, IVA 19 %, redondeo al 1.000).');
}

async function main(): Promise<void> {
  await seedCategories();
  await seedGlobalPricingRule();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
