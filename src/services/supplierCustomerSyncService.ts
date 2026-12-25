import { Customer, Supplier } from '../types';

export type SupplierSyncFieldKey =
  | 'name'
  | 'shortName'
  | 'taxCode'
  | 'phone'
  | 'address'
  | 'softwareCode'
  | 'reconciliationName'
  | 'code';

export interface SupplierCustomerFieldDiff {
  field: SupplierSyncFieldKey;
  label: string;
  supplierValue: string;
  customerValue: string;
  /** True for profile/contact fields that trigger the yellow warning; false for optional code rename when matched via MST */
  triggersWarning: boolean;
}

export interface SupplierCustomerComparison {
  supplier: Supplier;
  matchedCustomer: Customer | null;
  matchType: 'code_and_tax' | 'code' | 'tax' | 'none';
  matchLabel: string;
  /** Profile diffs that trigger the yellow warning banner & row badge */
  diffs: SupplierCustomerFieldDiff[];
  /** Optional code diff when matched by taxCode and supplier.code !== customer.code */
  codeDiff: SupplierCustomerFieldDiff | null;
  hasDiff: boolean;
}

const normUpper = (val?: string): string => (val || '').trim().toUpperCase();
const normText = (val?: string): string => (val || '').trim();

/**
 * Matches a Supplier against Customers using Supplier Code / Customer Code and Tax Code (MST),
 * then computes field-level differences between Supplier and Customer records.
 */
export function compareSupplierWithCustomers(
  supplier: Supplier,
  customers: Customer[]
): SupplierCustomerComparison {
  const supCode = normUpper(supplier.code);
  const supTax = normUpper(supplier.taxCode);

  let matchedCustomer: Customer | null = null;
  let matchType: SupplierCustomerComparison['matchType'] = 'none';

  // 1. Best match: matches BOTH code and taxCode
  if (supCode && supTax) {
    const bothMatch = customers.find(
      (c) => normUpper(c.code) === supCode && normUpper(c.taxCode) === supTax
    );
    if (bothMatch) {
      matchedCustomer = bothMatch;
      matchType = 'code_and_tax';
    }
  }

  // 2. Match by Mã ĐVCC === Mã KH
  if (!matchedCustomer && supCode) {
    const codeMatch = customers.find((c) => normUpper(c.code) === supCode);
    if (codeMatch) {
      matchedCustomer = codeMatch;
      matchType = 'code';
    }
  }

  // 3. Match by Mã số thuế (MST)
  if (!matchedCustomer && supTax) {
    const taxMatch = customers.find((c) => normUpper(c.taxCode) === supTax);
    if (taxMatch) {
      matchedCustomer = taxMatch;
      matchType = 'tax';
    }
  }

  if (!matchedCustomer) {
    return {
      supplier,
      matchedCustomer: null,
      matchType: 'none',
      matchLabel: 'Chưa có trong DS Khách hàng',
      diffs: [],
      codeDiff: null,
      hasDiff: false,
    };
  }

  const matchLabel =
    matchType === 'code_and_tax'
      ? `Khớp Mã (${matchedCustomer.code}) & MST (${matchedCustomer.taxCode})`
      : matchType === 'code'
      ? `Khớp Mã ĐVCC / Mã KH (${matchedCustomer.code})`
      : `Khớp Mã số thuế (${matchedCustomer.taxCode})`;

  const diffs: SupplierCustomerFieldDiff[] = [];

  if (normUpper(supplier.name) !== normUpper(matchedCustomer.name)) {
    diffs.push({
      field: 'name',
      label: 'Tên đơn vị',
      supplierValue: normText(supplier.name),
      customerValue: normText(matchedCustomer.name).toUpperCase(),
      triggersWarning: true,
    });
  }

  const supShort = normUpper(supplier.shortName || supplier.name);
  const custShort = normUpper(matchedCustomer.shortName || matchedCustomer.name);
  if (supShort !== custShort) {
    diffs.push({
      field: 'shortName',
      label: 'Tên gợi nhớ',
      supplierValue: normText(supplier.shortName),
      customerValue: normText(matchedCustomer.shortName || matchedCustomer.name).toUpperCase(),
      triggersWarning: true,
    });
  }

  if (normUpper(supplier.taxCode) !== normUpper(matchedCustomer.taxCode)) {
    diffs.push({
      field: 'taxCode',
      label: 'Mã số thuế',
      supplierValue: normText(supplier.taxCode),
      customerValue: normText(matchedCustomer.taxCode),
      triggersWarning: true,
    });
  }

  if (normText(supplier.phone) !== normText(matchedCustomer.phone)) {
    diffs.push({
      field: 'phone',
      label: 'Số điện thoại',
      supplierValue: normText(supplier.phone),
      customerValue: normText(matchedCustomer.phone),
      triggersWarning: true,
    });
  }

  if (normText(supplier.address) !== normText(matchedCustomer.address)) {
    diffs.push({
      field: 'address',
      label: 'Địa chỉ',
      supplierValue: normText(supplier.address),
      customerValue: normText(matchedCustomer.address),
      triggersWarning: true,
    });
  }

  if (normText(supplier.softwareCode) !== normText(matchedCustomer.softwareCode)) {
    diffs.push({
      field: 'softwareCode',
      label: 'Mã Phần Mềm',
      supplierValue: normText(supplier.softwareCode),
      customerValue: normText(matchedCustomer.softwareCode),
      triggersWarning: true,
    });
  }

  if (normText(supplier.reconciliationName) !== normText(matchedCustomer.reconciliationName)) {
    diffs.push({
      field: 'reconciliationName',
      label: 'Tên Đối Chiếu',
      supplierValue: normText(supplier.reconciliationName),
      customerValue: normText(matchedCustomer.reconciliationName),
      triggersWarning: true,
    });
  }

  const codeDiff: SupplierCustomerFieldDiff | null =
    normUpper(supplier.code) !== normUpper(matchedCustomer.code)
      ? {
          field: 'code',
          label: 'Mã ĐVCC ↔ Mã KH',
          supplierValue: normUpper(supplier.code),
          customerValue: normUpper(matchedCustomer.code),
          triggersWarning: false,
        }
      : null;

  return {
    supplier,
    matchedCustomer,
    matchType,
    matchLabel,
    diffs,
    codeDiff,
    hasDiff: diffs.length > 0,
  };
}

/**
 * Finds the best existing Customer matching a Supplier (used when adding suppliers to Customer list)
 */
export function findMatchingCustomerForSupplier(
  supplier: Supplier,
  customers: Customer[]
): { customer: Customer | null; reason: string } {
  const comp = compareSupplierWithCustomers(supplier, customers);
  return {
    customer: comp.matchedCustomer,
    reason: comp.matchedCustomer ? comp.matchLabel : '',
  };
}

/**
 * Applies selected customer field values onto a Supplier copy
 */
export function applyCustomerFieldsToSupplier(
  supplier: Supplier,
  customer: Customer,
  fieldsToApply: Set<SupplierSyncFieldKey>
): Supplier {
  const next: Supplier = { ...supplier };

  if (fieldsToApply.has('code') && normUpper(customer.code)) {
    next.code = normUpper(customer.code);
  }
  if (fieldsToApply.has('name')) {
    next.name = normText(customer.name).toUpperCase() || next.name;
  }
  if (fieldsToApply.has('shortName')) {
    next.shortName = normText(customer.shortName || customer.name).toUpperCase() || next.name;
  }
  if (fieldsToApply.has('taxCode')) {
    next.taxCode = normText(customer.taxCode);
  }
  if (fieldsToApply.has('phone')) {
    next.phone = normText(customer.phone);
  }
  if (fieldsToApply.has('address')) {
    next.address = normText(customer.address);
  }
  if (fieldsToApply.has('softwareCode')) {
    next.softwareCode = normText(customer.softwareCode);
  }
  if (fieldsToApply.has('reconciliationName')) {
    next.reconciliationName = normText(customer.reconciliationName);
  }

  return next;
}

/**
 * Finds the best existing Supplier matching a Customer (code+tax -> code -> tax).
 */
export function findMatchingSupplierForCustomer(
  customer: Customer,
  suppliers: Supplier[]
): { supplier: Supplier | null; matchType: 'code_and_tax' | 'code' | 'tax' | 'none' } {
  const custCode = normUpper(customer.code);
  const custTax = normUpper(customer.taxCode);

  if (custCode && custTax) {
    const bothMatch = suppliers.find(
      (s) => normUpper(s.code) === custCode && normUpper(s.taxCode) === custTax
    );
    if (bothMatch) return { supplier: bothMatch, matchType: 'code_and_tax' };
  }

  if (custCode) {
    const codeMatch = suppliers.find((s) => normUpper(s.code) === custCode);
    if (codeMatch) return { supplier: codeMatch, matchType: 'code' };
  }

  if (custTax) {
    const taxMatch = suppliers.find((s) => normUpper(s.taxCode) === custTax);
    if (taxMatch) return { supplier: taxMatch, matchType: 'tax' };
  }

  return { supplier: null, matchType: 'none' };
}

/**
 * Synchronizes one or more Customers flagged with isSupplier === true into the Suppliers list.
 * Matches existing suppliers by code/taxCode to update them in place, or appends new supplier records.
 * Unchecking isSupplier does NOT delete existing supplier records to preserve purchase history.
 */
export function syncCustomersIntoSuppliers(
  customersToCheck: Customer[],
  existingSuppliers: Supplier[]
): { suppliers: Supplier[]; addedCount: number; updatedCount: number } {
  const flagged = customersToCheck.filter((c) => Boolean(c.isSupplier));
  if (flagged.length === 0) {
    return { suppliers: existingSuppliers, addedCount: 0, updatedCount: 0 };
  }

  const nextSuppliers = existingSuppliers.map((s) => ({ ...s }));
  const today = new Date().toISOString().slice(0, 10);
  const ts = Date.now();
  let addedCount = 0;
  let updatedCount = 0;

  flagged.forEach((customer, idx) => {
    const upperCode = normUpper(customer.code) || `NCC-${ts}-${idx}`;
    const upperName = normText(customer.name).toUpperCase() || upperCode;
    const upperShort = normText(customer.shortName || customer.name).toUpperCase() || upperName;
    const { supplier: matched } = findMatchingSupplierForCustomer(customer, nextSuppliers);

    if (matched) {
      const mIdx = nextSuppliers.findIndex((s) => s.id === matched.id);
      if (mIdx !== -1) {
        const updated: Supplier = {
          ...nextSuppliers[mIdx],
          name: upperName,
          shortName: upperShort,
          softwareCode: normText(customer.softwareCode),
          reconciliationName: normText(customer.reconciliationName),
          taxCode: normText(customer.taxCode),
          phone: normText(customer.phone),
          address: normText(customer.address),
          notes: normText(customer.notes),
        };
        const changed =
          updated.name !== matched.name ||
          updated.shortName !== matched.shortName ||
          (updated.softwareCode || '') !== (matched.softwareCode || '') ||
          (updated.reconciliationName || '') !== (matched.reconciliationName || '') ||
          updated.taxCode !== matched.taxCode ||
          updated.phone !== matched.phone ||
          updated.address !== matched.address ||
          updated.notes !== matched.notes;
        if (changed) {
          nextSuppliers[mIdx] = updated;
          updatedCount += 1;
        }
      }
    } else {
      nextSuppliers.push({
        id: `sup-from-cust-${customer.id}-${ts}-${idx}`,
        code: upperCode,
        name: upperName,
        shortName: upperShort,
        softwareCode: normText(customer.softwareCode),
        reconciliationName: normText(customer.reconciliationName),
        taxCode: normText(customer.taxCode),
        phone: normText(customer.phone),
        address: normText(customer.address),
        notes: normText(customer.notes),
        createdAt: today,
      });
      addedCount += 1;
    }
  });

  return {
    suppliers: addedCount > 0 || updatedCount > 0 ? nextSuppliers : existingSuppliers,
    addedCount,
    updatedCount,
  };
}

