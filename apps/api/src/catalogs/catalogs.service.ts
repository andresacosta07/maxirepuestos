import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  catalogUpdateSchema,
  categoryCreateSchema,
  locationCreateSchema,
  nameCreateSchema,
  normalizeKey,
  supplierCreateSchema,
  toUpper,
  type CatalogKind,
} from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { guarded } from '../common/prisma-errors';
import { parseWith } from '../common/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;
/** The lists whose items have just a name (categories also have a SKU prefix, locations a code). */
type NamedKind = 'categories' | 'brands' | 'suppliers' | 'positions' | 'sides';
type Patch = ReturnType<typeof catalogUpdateSchema.parse>;

const DUPLICATE = 'Ya existe un registro con ese nombre';
const NOT_FOUND = 'Registro no encontrado';
const NAMED_SELECT = { id: true, name: true, isActive: true } as const;
const SUPPLIER_SELECT = { id: true, name: true, email: true, phone: true, contactName: true, prepaid: true, isActive: true } as const;
const CATEGORY_SELECT = { id: true, name: true, skuPrefix: true, requiresPosition: true, requiresSide: true, isActive: true } as const;
const LOCATION_SELECT = { id: true, code: true, description: true, isActive: true } as const;

/** The fields of a patch that only make sense for some lists. */
const SUPPLIER_FIELDS = ['email', 'phone', 'contactName', 'prepaid'] as const;
const CATEGORY_FIELDS = ['requiresPosition', 'requiresSide'] as const;

@Injectable()
export class CatalogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  /** Every item with how many products use it (to decide whether it can be removed or only deactivated). */
  async list(kind: CatalogKind) {
    const count = { _count: { select: { products: true } } } as const;
    const withCount = <T extends { _count: { products: number } }>(rows: T[]) =>
      rows.map(({ _count, ...rest }) => ({ ...rest, productCount: _count.products }));

    switch (kind) {
      case 'categories':
        return withCount(await this.prisma.category.findMany({ orderBy: { name: 'asc' }, select: { ...CATEGORY_SELECT, ...count } }));
      case 'brands':
        return withCount(await this.prisma.brand.findMany({ orderBy: { name: 'asc' }, select: { ...NAMED_SELECT, ...count } }));
      case 'suppliers':
        return withCount(await this.prisma.supplier.findMany({ orderBy: { name: 'asc' }, select: { ...SUPPLIER_SELECT, ...count } }));
      case 'positions':
        return withCount(await this.prisma.position.findMany({ orderBy: { name: 'asc' }, select: { ...NAMED_SELECT, ...count } }));
      case 'sides':
        return withCount(await this.prisma.side.findMany({ orderBy: { name: 'asc' }, select: { ...NAMED_SELECT, ...count } }));
      case 'locations':
        return withCount(await this.prisma.location.findMany({ orderBy: { code: 'asc' }, select: { ...LOCATION_SELECT, ...count } }));
    }
  }

  async create(kind: CatalogKind, body: unknown, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const created = await this.insert(tx, kind, body);
          await this.audit.log({ entity: kind, entityId: created.id, action: 'CREATE', userId, ip, changes: { after: created } }, tx);
          return created;
        }),
      DUPLICATE,
    );
  }

  async update(kind: CatalogKind, id: string, body: unknown, ip?: string) {
    const input = parseWith(catalogUpdateSchema, body);
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const updated = await this.change(tx, kind, id, input);
          await this.audit.log({ entity: kind, entityId: id, action: 'UPDATE', userId, ip, changes: { changes: input } }, tx);
          return updated;
        }),
      DUPLICATE,
    );
  }

  private async insert(tx: Tx, kind: CatalogKind, body: unknown): Promise<{ id: string }> {
    if (kind === 'categories') {
      const { name, skuPrefix, requiresPosition, requiresSide } = parseWith(categoryCreateSchema, body);
      return tx.category.create({ data: { name, nameKey: normalizeKey(name), skuPrefix, requiresPosition, requiresSide }, select: CATEGORY_SELECT });
    }
    if (kind === 'locations') {
      const { code, description } = parseWith(locationCreateSchema, body);
      return tx.location.create({ data: { code, codeKey: normalizeKey(code), description }, select: LOCATION_SELECT });
    }
    if (kind === 'suppliers') {
      const { name, email, phone, contactName, prepaid } = parseWith(supplierCreateSchema, body);
      return tx.supplier.create({ data: { name, nameKey: normalizeKey(name), email, phone, contactName, prepaid }, select: SUPPLIER_SELECT });
    }
    const { name } = parseWith(nameCreateSchema, body);
    const data = { name, nameKey: normalizeKey(name) };
    switch (kind) {
      case 'brands':
        return tx.brand.create({ data, select: NAMED_SELECT });
      case 'positions':
        return tx.position.create({ data, select: NAMED_SELECT });
      case 'sides':
        return tx.side.create({ data, select: NAMED_SELECT });
    }
  }

  private async change(tx: Tx, kind: CatalogKind, id: string, input: Patch) {
    await this.assertExists(tx, kind, id);
    this.assertFieldsApply(kind, input);

    if (kind === 'locations') {
      return tx.location.update({
        where: { id },
        data: {
          ...(input.name !== undefined && { code: toUpper(input.name), codeKey: normalizeKey(input.name) }),
          ...(input.isActive !== undefined && { isActive: input.isActive }),
        },
        select: LOCATION_SELECT,
      });
    }

    // Every name is kept in capitals.
    const name = input.name === undefined ? undefined : toUpper(input.name);
    const data = {
      ...(name !== undefined && { name, nameKey: normalizeKey(name) }),
      ...(input.isActive !== undefined && { isActive: input.isActive }),
      ...(kind === 'suppliers' && { email: input.email, phone: input.phone, contactName: input.contactName, prepaid: input.prepaid }),
      ...(kind === 'categories' && { requiresPosition: input.requiresPosition, requiresSide: input.requiresSide }),
    };
    return this.updateNamed(tx, kind, id, data);
  }

  /** A patch can only carry the fields of its own list (e.g. an e-mail only makes sense for a supplier). */
  private assertFieldsApply(kind: CatalogKind, input: Patch): void {
    const sent = (fields: readonly (keyof Patch)[]) => fields.some((f) => input[f] !== undefined);
    if (kind !== 'suppliers' && sent(SUPPLIER_FIELDS))
      throw new BadRequestException('Correo, teléfono, representante y «de contado» solo aplican a los proveedores');
    if (kind !== 'categories' && sent(CATEGORY_FIELDS)) throw new BadRequestException('Posición y lado obligatorios solo aplican a las categorías');
  }
  private updateNamed(tx: Tx, kind: NamedKind, id: string, data: Prisma.CategoryUpdateInput & Prisma.SupplierUpdateInput) {
    switch (kind) {
      case 'categories':
        return tx.category.update({ where: { id }, data, select: CATEGORY_SELECT });
      case 'brands':
        return tx.brand.update({ where: { id }, data, select: NAMED_SELECT });
      case 'suppliers':
        return tx.supplier.update({ where: { id }, data, select: SUPPLIER_SELECT });
      case 'positions':
        return tx.position.update({ where: { id }, data, select: NAMED_SELECT });
      case 'sides':
        return tx.side.update({ where: { id }, data, select: NAMED_SELECT });
    }
  }

  private async assertExists(tx: Tx, kind: CatalogKind, id: string): Promise<void> {
    if (!(await this.findId(tx, kind, id))) throw new NotFoundException(NOT_FOUND);
  }

  private findId(tx: Tx, kind: CatalogKind, id: string) {
    const args = { where: { id }, select: { id: true } } as const;
    switch (kind) {
      case 'categories':
        return tx.category.findUnique(args);
      case 'brands':
        return tx.brand.findUnique(args);
      case 'suppliers':
        return tx.supplier.findUnique(args);
      case 'positions':
        return tx.position.findUnique(args);
      case 'sides':
        return tx.side.findUnique(args);
      case 'locations':
        return tx.location.findUnique(args);
    }
  }
}
