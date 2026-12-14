import { prisma } from '@hotel-pms/db';

export class GLMappingService {
  /**
   * Resolves the Asset/Clearing GL account ID for a given Payment Method.
   * Maps:
   * CASH -> 1000 Cash on Hand
   * CARD -> 1110 Credit Card Receivable
   * BANK_TRANSFER -> 1130 Bank Transfer Receivable
   * CHEQUE -> 1150 Cheques in Hand
   * ROOM_CHARGE -> 1100 Guest Ledger Receivable
   * CITY_LEDGER -> 1140 City Ledger Receivable
   */
  static async getAssetAccountForMethod(propertyId: string, method: string): Promise<string> {
    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });
    if (!property) throw new Error('Property not found');

    const settings = (property.settings as any) || {};
    const assetMap = settings?.accountingConfig?.assetAccounts || {};

    // Complimentary is a contra-revenue transaction, not an asset/tender.
    // Keep it on its dedicated allowance account even if an old property
    // setting incorrectly placed it under assetAccounts.
    let targetCode = method === 'COMPLIMENTARY'
      ? (settings?.accountingConfig?.contraRevenueAccounts?.COMPLIMENTARY || '4950')
      : assetMap[method];

    // 2. If no explicit override, use the standard USALI default mappings
    if (!targetCode) {
      switch (method) {
        case 'CASH':
          targetCode = '1000'; // Cash on Hand
          break;
        case 'CARD':
        case 'POS':
        case 'CARD_OFFLINE':
        case 'PAYMENT_GATEWAY':
          targetCode = '1110'; // Credit Card Receivable
          break;
        case 'BANK_TRANSFER':
          targetCode = '1130'; // Bank Transfer Receivable
          break;
        case 'CHEQUE':
          targetCode = '1150'; // Cheques in Hand
          break;
        case 'MOBILE_PAYMENT':
          targetCode = '1135'; // Mobile Money Receivable
          break;
        case 'ROOM_CHARGE':
          targetCode = '1100'; // Guest Ledger
          break;
        case 'CITY_LEDGER':
          targetCode = '1140'; // City Ledger
          break;
        case 'COMPLIMENTARY':
          // For POS orders settled as COMPLIMENTARY, debit the dedicated
          // complimentary allowance account, never the discount account.
          targetCode = targetCode || '4950';
          break;
        default:
          throw new Error(`Cannot resolve automatic GL mapping for payment method: ${method}`);
      }
    }

    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: targetCode, isActive: true }
    });

    if (!account) {
      throw new Error(`Required GL Account Code ${targetCode} is missing or inactive for this property.`);
    }

    return account.id;
  }

  /**
   * Resolves the Guest Ledger Receivable account (1100).
   * Used for crediting during folio payments.
   */
  static async getGuestLedgerAccount(propertyId: string): Promise<string> {
    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: '1100', isActive: true }
    });
    if (!account) {
      throw new Error(`Guest Ledger GL Account (1100) is missing for this property.`);
    }
    return account.id;
  }

  /** Resolves the city-ledger AR control account (1140). */
  static async getCityLedgerAccount(propertyId: string): Promise<string> {
    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: '1140', isActive: true }
    });
    if (!account) {
      throw new Error(`City Ledger Receivable GL Account (1140) is missing for this property.`);
    }
    return account.id;
  }

  /** Resolves the liability used for guest credits transferred for refund. */
  static async getGuestRefundsPayableAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');
    const settings = (property.settings as Record<string, unknown>) || {};
    const accountingConfig = (settings.accountingConfig as Record<string, unknown>) || {};
    const liabilityAccounts = (accountingConfig.liabilityAccounts as Record<string, unknown>) || {};
    const targetCode = typeof liabilityAccounts.GUEST_REFUNDS === 'string' ? liabilityAccounts.GUEST_REFUNDS : '2160';
    const account = await prisma.chartOfAccount.findFirst({ where: { propertyId, code: targetCode, type: 'LIABILITY', isActive: true } });
    if (!account) throw new Error(`Guest Refunds Payable GL Account Code ${targetCode} is missing or inactive for this property.`);
    return account.id;
  }

  /** Resolves the liability used for unapplied corporate receipts. */
  static async getCorporateAdvancesAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');
    const settings = (property.settings as Record<string, unknown>) || {};
    const accountingConfig = (settings.accountingConfig as Record<string, unknown>) || {};
    const liabilityAccounts = (accountingConfig.liabilityAccounts as Record<string, unknown>) || {};
    const targetCode = typeof liabilityAccounts.CORPORATE_ADVANCES === 'string'
      ? liabilityAccounts.CORPORATE_ADVANCES
      : '2300';
    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: targetCode, type: 'LIABILITY', isActive: true },
    });
    if (!account) throw new Error(`Corporate Advances GL Account Code ${targetCode} is missing or inactive for this property.`);
    return account.id;
  }

  private static readonly SPA_GL_DEFAULTS = [
    { code: '4150', name: 'Spa Service Revenue', type: 'REVENUE' as const, category: 'Operating Revenue', normalBalance: 'CREDIT' },
    { code: '4160', name: 'Spa Retail Revenue', type: 'REVENUE' as const, category: 'Operating Revenue', normalBalance: 'CREDIT' },
    { code: '2350', name: 'Spa Prepaid & Package Liability', type: 'LIABILITY' as const, category: 'Current Liabilities', normalBalance: 'CREDIT' },
    { code: '2155', name: 'Accrued Spa Commissions Payable', type: 'LIABILITY' as const, category: 'Current Liabilities', normalBalance: 'CREDIT' },
    { code: '5050', name: 'Cost of Spa Retail Goods', type: 'EXPENSE' as const, category: 'Cost of Goods Sold', normalBalance: 'DEBIT' },
    { code: '5060', name: 'Cost of Spa Treatment Consumables', type: 'EXPENSE' as const, category: 'Cost of Goods Sold', normalBalance: 'DEBIT' },
    { code: '6150', name: 'Spa Commission Expense', type: 'EXPENSE' as const, category: 'Operating Expenses', normalBalance: 'DEBIT' },
  ];

  static async ensureSpaGlAccounts(propertyId: string, tx?: any): Promise<void> {
    const db = tx ?? prisma;
    for (const acc of this.SPA_GL_DEFAULTS) {
      await db.chartOfAccount.upsert({
        where: { propertyId_code: { propertyId, code: acc.code } },
        update: {},
        create: {
          propertyId,
          code: acc.code,
          name: acc.name,
          type: acc.type,
          category: acc.category,
          normalBalance: acc.normalBalance,
          isActive: true,
        },
      });
    }
  }

  /**
   * Resolves the Revenue GL Account dynamically based on FnbClass / Spa revenue class.
   * Do not guess or fallback to wildcards.
   */
  static async getPosRevenueAccount(propertyId: string, fnbClass: string): Promise<string> {
    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });
    if (!property) throw new Error('Property not found');

    const settings = (property.settings as any) || {};
    const revenueMap = settings?.accountingConfig?.revenueAccounts || {};

    // OTHER is a legacy/default POS category value. For POS revenue it must
    // not silently fall through to Other Operating Revenue; only recreation
    // items should use the pool mapping, while unclassified F&B is FOOD.
    const normalizedFnbClass = fnbClass === 'OTHER' ? 'FOOD' : fnbClass;
    if (normalizedFnbClass === 'SPA_SERVICE' || normalizedFnbClass === 'SPA_RETAIL') {
      await this.ensureSpaGlAccounts(propertyId);
    }

    const configuredCode = normalizedFnbClass === 'POOL'
      ? (revenueMap.POOL || '4100')
      : normalizedFnbClass === 'SPA_SERVICE'
        ? (revenueMap.SPA_SERVICE || '4150')
        : normalizedFnbClass === 'SPA_RETAIL'
          ? (revenueMap.SPA_RETAIL || '4160')
          : revenueMap[normalizedFnbClass];

    if (!configuredCode) {
      throw new Error(`Revenue GL mapping required for class: ${normalizedFnbClass}. Please configure Property Settings (accountingConfig.revenueAccounts).`);
    }

    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: configuredCode, isActive: true }
    });

    if (!account) {
      throw new Error(`Configured Revenue GL Account Code ${configuredCode} for ${normalizedFnbClass} is missing or inactive for this property.`);
    }

    return account.id;
  }

  /**
   * Resolves event revenue using the property's chart, never an arbitrary
   * account. Event/Banquet is the production fallback for hall and equipment
   * at properties whose settings predate category-level event mappings.
   */
  static async getEventRevenueAccount(propertyId: string, category: string): Promise<string> {
    const property = await prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');
    const settings = (property.settings as Record<string, unknown>) || {};
    const accountingConfig = (settings.accountingConfig as Record<string, unknown>) || {};
    const revenueMap = (accountingConfig.revenueAccounts as Record<string, unknown>) || {};
    const normalized = String(category || 'OTHER').toUpperCase();
    const configuredKey = normalized === 'HALL' ? 'EVENT_HALL'
      : normalized === 'EQUIPMENT' ? 'EVENT_EQUIPMENT'
        : normalized === 'FOOD' ? 'FOOD'
          : 'EVENT_OTHER';
    const configured = typeof revenueMap[configuredKey] === 'string' ? revenueMap[configuredKey] as string : undefined;
    const fallback = normalized === 'FOOD' ? (typeof revenueMap.FOOD === 'string' ? revenueMap.FOOD as string : '4250') : '4300';
    const code = configured || fallback;
    const account = await prisma.chartOfAccount.findFirst({ where: { propertyId, code, type: 'REVENUE', isActive: true } });
    if (!account) throw new Error(`Event ${normalized} revenue GL account ${code} is missing or inactive for this property.`);
    return account.id;
  }

  /**
   * Resolves the Laundry Revenue GL Account.
   * Reads from accountingConfig.revenueAccounts.LAUNDRY, default seeded to 4300.
   */
  static async getLaundryRevenueAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });
    if (!property) throw new Error('Property not found');

    const settings = (property.settings as any) || {};
    const revenueMap = settings?.accountingConfig?.revenueAccounts || {};

    const configuredCode = revenueMap['LAUNDRY'];

    if (!configuredCode) {
      throw new Error(`Laundry revenue GL mapping required. Please configure Property Settings (accountingConfig.revenueAccounts.LAUNDRY).`);
    }

    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: configuredCode, isActive: true }
    });

    if (!account) {
      throw new Error(`Configured Laundry Revenue GL Account Code ${configuredCode} is missing or inactive for this property.`);
    }

    return account.id;
  }

  /** Resolves the configured fallback revenue account for manually issued AR invoices. */
  static async getOtherRevenueAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');
    const settings = (property.settings as Record<string, unknown>) || {};
    const accountingConfig = (settings.accountingConfig as Record<string, unknown>) || {};
    const revenueAccounts = (accountingConfig.revenueAccounts as Record<string, unknown>) || {};
    const targetCode = typeof revenueAccounts.OTHER === 'string' ? revenueAccounts.OTHER : '4400';
    const account = await prisma.chartOfAccount.findFirst({ where: { propertyId, code: targetCode, type: 'REVENUE', isActive: true } });
    if (!account) throw new Error(`Other operating revenue GL Account Code ${targetCode} is missing or inactive for this property.`);
    return account.id;
  }

  /**
   * Resolves the Discount Allowance (Contra-Revenue) GL Account.
   * Reads from accountingConfig.contraRevenueAccounts.DISCOUNT.
   */
  static async getDiscountAllowanceAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });

    const settings = (property?.settings as any) || {};
    const contraMap = settings?.accountingConfig?.contraRevenueAccounts || {};
    const configuredCode = contraMap['DISCOUNT'] || '4900';

    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: configuredCode, isActive: true }
    });

    if (!account) {
      throw new Error(`GL Account Code ${configuredCode} is missing or inactive for property ${propertyId}.`);
    }

    return account.id;
  }

  /**
   * Resolves the Complimentary Allowance (Contra-Revenue) GL Account.
   * Reads from accountingConfig.contraRevenueAccounts.COMPLIMENTARY.
   */
  static async getComplimentaryAllowanceAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });

    const settings = (property?.settings as any) || {};
    const contraMap = settings?.accountingConfig?.contraRevenueAccounts || {};
    const configuredCode = contraMap['COMPLIMENTARY'] || '4950';

    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: configuredCode, isActive: true }
    });

    if (!account) {
      throw new Error(`GL Account Code ${configuredCode} is missing or inactive for property ${propertyId}.`);
    }

    return account.id;
  }

  /**
   * Resolves the Tax Payable (Liability) GL Account.
   * Reads from accountingConfig.liabilityAccounts.TAX (defaulting to 2200).
   */
  static async getTaxPayableAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });

    const settings = (property?.settings as any) || {};
    const liabilityMap = settings?.accountingConfig?.liabilityAccounts || {};
    const configuredCode = liabilityMap['TAX'] || '2200';

    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: configuredCode, isActive: true }
    });

    if (!account) {
      throw new Error(`Tax Liability GL Account Code ${configuredCode} is missing or inactive for property ${propertyId}.`);
    }

    return account.id;
  }

  /**
   * Resolves the Service Charge Payable (Liability) GL Account.
   * Reads from accountingConfig.liabilityAccounts.SERVICE_CHARGE (defaulting to 2210).
   */
  static async getServiceChargePayableAccount(propertyId: string): Promise<string> {
    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });

    const settings = (property?.settings as any) || {};
    const liabilityMap = settings?.accountingConfig?.liabilityAccounts || {};
    const configuredCode = liabilityMap['SERVICE_CHARGE'] || '2210';

    const account = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: configuredCode, isActive: true }
    });

    if (!account) {
      throw new Error(`Service Charge Liability GL Account Code ${configuredCode} is missing or inactive for property ${propertyId}.`);
    }

    return account.id;
  }

  static async getSpaPrepaidLiabilityAccount(propertyId: string): Promise<string> {
    await this.ensureSpaGlAccounts(propertyId);
    const property = await prisma.property.findUnique({ where: { id: propertyId } });
    const settings = (property?.settings as any) || {};
    const code = settings?.accountingConfig?.liabilityAccounts?.SPA_PREPAID || '2350';
    const account = await prisma.chartOfAccount.findFirst({ where: { propertyId, code, isActive: true } });
    if (!account) throw new Error(`Spa Prepaid Liability GL Account ${code} is missing or inactive.`);
    return account.id;
  }

  static async getSpaCommissionAccounts(propertyId: string, tx?: any): Promise<{ expenseId: string; payableId: string }> {
    const db = tx ?? prisma;
    await this.ensureSpaGlAccounts(propertyId, db);
    const [expense, payable] = await Promise.all([
      db.chartOfAccount.findFirst({ where: { propertyId, code: '6150', isActive: true }, select: { id: true } }),
      db.chartOfAccount.findFirst({ where: { propertyId, code: '2155', isActive: true }, select: { id: true } }),
    ]);
    if (!expense || !payable) {
      throw new Error('Spa Commission GL accounts (6150 / 2155) are missing or inactive for this property.');
    }
    return { expenseId: expense.id, payableId: payable.id };
  }
}
