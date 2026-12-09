import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { api } from '../../services/api';
import { Button } from '../ui/Button';
import { ModalShell } from './ModalShell';
import {
  buildCreateMedicinePayload,
  defaultExpiry,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
  validateNewMedicineForm,
} from './inventoryConfig';

function createInitialFormState(facilities, suppliers) {
  return {
    name: '',
    generic_name: '',
    category: 'Antibiotics',
    strength: '',
    formulation: 'Tablet',
    unit: 'tablets',
    facility_id: facilities[0]?.id || 'FAC-01',
    batch_number: '',
    initial_quantity: '100',
    expiry_date: defaultExpiry(180),
    unit_cost: '15',
    safety_stock: '30',
    supplier_id: suppliers[0]?.id || 'SUP-01',
    storage_requirement: 'ambient',
    cold_chain_required: false,
    initial_daily_demand: '',
  };
}

/**
 * Validated modal form for creating a medicine master record and its initial facility batch.
 */
export function AddMedicineModal({ open, onOpenChange, facilities, suppliers, onSuccess }) {
  const [form, setForm] = useState(() => createInitialFormState(facilities, suppliers));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm((prev) => ({
      ...prev,
      facility_id: facilities[0]?.id || prev.facility_id,
      supplier_id: suppliers[0]?.id || prev.supplier_id,
    }));
    setError('');
  }, [open, facilities, suppliers]);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const validationError = validateNewMedicineForm(form);
    if (validationError) return setError(validationError);

    setBusy(true);
    try {
      await api.createMedicine(buildCreateMedicinePayload(form));
      onOpenChange(false);
      onSuccess(`Added ${form.name.trim()} (${form.strength.trim()}) to facility inventory.`);
    } catch (err) {
      setError(err.message || 'Failed to create medicine');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      title="Add Medicine Formulation"
      subtitle="Creates a medicine master record and seeds its initial facility batch (costs in INR)."
      wide
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="add-med-name" className={MODAL_LABEL_CLS}>
              Medicine Name *
            </label>
            <input
              id="add-med-name"
              required
              value={form.name}
              onChange={(e) => setField('name', e.target.value)}
              placeholder="e.g. Doxycycline"
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-gen" className={MODAL_LABEL_CLS}>
              Generic Name
            </label>
            <input
              id="add-med-gen"
              value={form.generic_name}
              onChange={(e) => setField('generic_name', e.target.value)}
              placeholder="Optional"
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-cat" className={MODAL_LABEL_CLS}>
              Category *
            </label>
            <input
              id="add-med-cat"
              required
              value={form.category}
              onChange={(e) => setField('category', e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-str" className={MODAL_LABEL_CLS}>
              Strength *
            </label>
            <input
              id="add-med-str"
              required
              value={form.strength}
              onChange={(e) => setField('strength', e.target.value)}
              placeholder="e.g. 100 mg"
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-form" className={MODAL_LABEL_CLS}>
              Formulation *
            </label>
            <input
              id="add-med-form"
              required
              value={form.formulation}
              onChange={(e) => setField('formulation', e.target.value)}
              placeholder="Tablet, Vial, Capsule..."
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-unit" className={MODAL_LABEL_CLS}>
              Measurement Unit *
            </label>
            <input
              id="add-med-unit"
              required
              value={form.unit}
              onChange={(e) => setField('unit', e.target.value)}
              placeholder="tablets, vials, ampoules..."
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-fac" className={MODAL_LABEL_CLS}>
              Healthcare Facility *
            </label>
            <select
              id="add-med-fac"
              value={form.facility_id}
              onChange={(e) => setField('facility_id', e.target.value)}
              className={MODAL_INPUT_CLS}
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="add-med-sup" className={MODAL_LABEL_CLS}>
              Primary Supplier
            </label>
            <select
              id="add-med-sup"
              value={form.supplier_id}
              onChange={(e) => setField('supplier_id', e.target.value)}
              className={MODAL_INPUT_CLS}
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.base_lead_time_days}d)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="add-med-batch" className={MODAL_LABEL_CLS}>
              Batch Number *
            </label>
            <input
              id="add-med-batch"
              required
              value={form.batch_number}
              onChange={(e) => setField('batch_number', e.target.value)}
              placeholder="e.g. DOXY-26A"
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-qty" className={MODAL_LABEL_CLS}>
              Initial Quantity *
            </label>
            <input
              id="add-med-qty"
              type="number"
              min="1"
              step="1"
              required
              value={form.initial_quantity}
              onChange={(e) => setField('initial_quantity', e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-exp" className={MODAL_LABEL_CLS}>
              Expiry Date *
            </label>
            <input
              id="add-med-exp"
              type="date"
              required
              value={form.expiry_date}
              onChange={(e) => setField('expiry_date', e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-cost" className={MODAL_LABEL_CLS}>
              Unit Cost (₹ INR) *
            </label>
            <input
              id="add-med-cost"
              type="number"
              min="0"
              step="0.01"
              required
              value={form.unit_cost}
              onChange={(e) => setField('unit_cost', e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-safety" className={MODAL_LABEL_CLS}>
              Minimum Safety Stock *
            </label>
            <input
              id="add-med-safety"
              type="number"
              min="0"
              step="1"
              required
              value={form.safety_stock}
              onChange={(e) => setField('safety_stock', e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-demand" className={MODAL_LABEL_CLS}>
              Initial Daily Demand Est. (Optional)
            </label>
            <input
              id="add-med-demand"
              type="number"
              min="0"
              step="0.5"
              placeholder="Leave blank if unknown"
              value={form.initial_daily_demand}
              onChange={(e) => setField('initial_daily_demand', e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-stor" className={MODAL_LABEL_CLS}>
              Storage Requirement
            </label>
            <select
              id="add-med-stor"
              value={form.cold_chain_required ? 'cold_chain' : form.storage_requirement}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  storage_requirement: e.target.value,
                  cold_chain_required: e.target.value === 'cold_chain',
                }))
              }
              className={MODAL_INPUT_CLS}
            >
              <option value="ambient">Ambient (15–25°C)</option>
              <option value="cold_chain">Cold Chain (2–8°C)</option>
              <option value="controlled">Controlled Vault</option>
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 text-xs text-[#0F172A]">
              <input
                type="checkbox"
                checked={form.cold_chain_required}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    cold_chain_required: e.target.checked,
                    storage_requirement: e.target.checked ? 'cold_chain' : 'ambient',
                  }))
                }
              />
              Requires Cold-Chain Logistics
            </label>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded bg-red-50 px-3 py-2 text-xs text-[#B91C1C]">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Dialog.Close asChild>
            <Button variant="secondary" size="sm" disabled={busy}>
              Cancel
            </Button>
          </Dialog.Close>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Saving...' : 'Save Medicine & Stock'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}
