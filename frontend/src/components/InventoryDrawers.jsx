import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { api } from '../services/api';
import { formatINRPrecise } from '../utils/format';
import { Button } from './ui/Button';

function ModalShell({ open, onOpenChange, title, subtitle, children, wide = false }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px]" />
        <Dialog.Content
          className={`fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[94vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-2xl ${
            wide ? 'max-w-[880px]' : 'max-w-lg'
          }`}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-3.5">
            <div>
              <Dialog.Title className="text-sm font-semibold text-[#0F172A]">{title}</Dialog.Title>
              {subtitle && (
                <Dialog.Description className="mt-0.5 text-xs text-[#475569]">
                  {subtitle}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close modal"
                className="rounded p-1 text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="panel-scroll flex-1 overflow-y-auto p-5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const INPUT_CLS =
  'mt-1 h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]';
const LABEL_CLS = 'block text-xs font-medium text-[#475569]';

function isIndivisibleUnit(unit) {
  if (!unit) return true;
  const u = unit.trim().toLowerCase();
  return !['ml', 'l', 'liter', 'liters', 'litre', 'litres', 'g', 'kg', 'mg'].includes(u);
}

function defaultExpiry(days = 180) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function AddMedicineModal({ open, onOpenChange, facilities, suppliers, onSuccess }) {
  const [form, setForm] = useState({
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
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm((prev) => ({
        ...prev,
        facility_id: facilities[0]?.id || prev.facility_id,
        supplier_id: suppliers[0]?.id || prev.supplier_id,
      }));
      setError('');
    }
  }, [open, facilities, suppliers]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const qty = Number(form.initial_quantity);
    const cost = Number(form.unit_cost);
    const safety = Number(form.safety_stock);
    if (!(qty > 0)) return setError('Initial quantity must be greater than 0.');
    if (isIndivisibleUnit(form.unit) && !Number.isInteger(qty)) {
      return setError(
        `Initial quantity for indivisible packages (${form.unit}) must be a whole number.`
      );
    }
    if (cost < 0 || safety < 0) return setError('Cost and safety stock cannot be negative.');
    if (form.expiry_date < new Date().toISOString().slice(0, 10)) {
      return setError('Expiry date cannot be in the past.');
    }

    setBusy(true);
    try {
      await api.createMedicine({
        name: form.name.trim(),
        generic_name: form.generic_name.trim(),
        category: form.category.trim(),
        strength: form.strength.trim(),
        formulation: form.formulation.trim(),
        unit: form.unit.trim(),
        facility_id: form.facility_id,
        batch_number: form.batch_number.trim(),
        initial_quantity: qty,
        expiry_date: form.expiry_date,
        unit_cost: cost,
        safety_stock: safety,
        supplier_id: form.supplier_id,
        storage_requirement: form.cold_chain_required ? 'cold_chain' : form.storage_requirement,
        cold_chain_required: form.cold_chain_required,
        initial_daily_demand:
          form.initial_daily_demand !== '' ? Number(form.initial_daily_demand) : null,
      });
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
            <label htmlFor="add-med-name" className={LABEL_CLS}>
              Medicine Name *
            </label>
            <input
              id="add-med-name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Doxycycline"
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-gen" className={LABEL_CLS}>
              Generic Name
            </label>
            <input
              id="add-med-gen"
              value={form.generic_name}
              onChange={(e) => setForm({ ...form, generic_name: e.target.value })}
              placeholder="Optional"
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-cat" className={LABEL_CLS}>
              Category *
            </label>
            <input
              id="add-med-cat"
              required
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-str" className={LABEL_CLS}>
              Strength *
            </label>
            <input
              id="add-med-str"
              required
              value={form.strength}
              onChange={(e) => setForm({ ...form, strength: e.target.value })}
              placeholder="e.g. 100 mg"
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-form" className={LABEL_CLS}>
              Formulation *
            </label>
            <input
              id="add-med-form"
              required
              value={form.formulation}
              onChange={(e) => setForm({ ...form, formulation: e.target.value })}
              placeholder="Tablet, Vial, Capsule..."
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-unit" className={LABEL_CLS}>
              Measurement Unit *
            </label>
            <input
              id="add-med-unit"
              required
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              placeholder="tablets, vials, ampoules..."
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-fac" className={LABEL_CLS}>
              Healthcare Facility *
            </label>
            <select
              id="add-med-fac"
              value={form.facility_id}
              onChange={(e) => setForm({ ...form, facility_id: e.target.value })}
              className={INPUT_CLS}
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="add-med-sup" className={LABEL_CLS}>
              Primary Supplier
            </label>
            <select
              id="add-med-sup"
              value={form.supplier_id}
              onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}
              className={INPUT_CLS}
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.base_lead_time_days}d)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="add-med-batch" className={LABEL_CLS}>
              Batch Number *
            </label>
            <input
              id="add-med-batch"
              required
              value={form.batch_number}
              onChange={(e) => setForm({ ...form, batch_number: e.target.value })}
              placeholder="e.g. DOXY-26A"
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-qty" className={LABEL_CLS}>
              Initial Quantity *
            </label>
            <input
              id="add-med-qty"
              type="number"
              min="1"
              step="1"
              required
              value={form.initial_quantity}
              onChange={(e) => setForm({ ...form, initial_quantity: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-exp" className={LABEL_CLS}>
              Expiry Date *
            </label>
            <input
              id="add-med-exp"
              type="date"
              required
              value={form.expiry_date}
              onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-cost" className={LABEL_CLS}>
              Unit Cost (₹ INR) *
            </label>
            <input
              id="add-med-cost"
              type="number"
              min="0"
              step="0.01"
              required
              value={form.unit_cost}
              onChange={(e) => setForm({ ...form, unit_cost: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-safety" className={LABEL_CLS}>
              Minimum Safety Stock *
            </label>
            <input
              id="add-med-safety"
              type="number"
              min="0"
              step="1"
              required
              value={form.safety_stock}
              onChange={(e) => setForm({ ...form, safety_stock: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-demand" className={LABEL_CLS}>
              Initial Daily Demand Est. (Optional)
            </label>
            <input
              id="add-med-demand"
              type="number"
              min="0"
              step="0.5"
              placeholder="Leave blank if unknown"
              value={form.initial_daily_demand}
              onChange={(e) => setForm({ ...form, initial_daily_demand: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="add-med-stor" className={LABEL_CLS}>
              Storage Requirement
            </label>
            <select
              id="add-med-stor"
              value={form.cold_chain_required ? 'cold_chain' : form.storage_requirement}
              onChange={(e) =>
                setForm({
                  ...form,
                  storage_requirement: e.target.value,
                  cold_chain_required: e.target.value === 'cold_chain',
                })
              }
              className={INPUT_CLS}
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
                  setForm({
                    ...form,
                    cold_chain_required: e.target.checked,
                    storage_requirement: e.target.checked ? 'cold_chain' : 'ambient',
                  })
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

export function AddBatchModal({ open, onOpenChange, facilities, medicines, prefill, onSuccess }) {
  const [facilityId, setFacilityId] = useState(
    prefill?.facility_id || facilities[0]?.id || 'FAC-01'
  );
  const [medicineId, setMedicineId] = useState(prefill?.medicine_id || medicines[0]?.id || '');
  const [batchNo, setBatchNo] = useState('');
  const [quantity, setQuantity] = useState('50');
  const [expiryDate, setExpiryDate] = useState(defaultExpiry(150));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setFacilityId(prefill?.facility_id || facilities[0]?.id || 'FAC-01');
      setMedicineId(prefill?.medicine_id || medicines[0]?.id || '');
      setBatchNo(`BAT-${Math.random().toString(36).slice(2, 7).toUpperCase()}`);
      setError('');
    }
  }, [open, prefill, facilities, medicines]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const numQty = Number(quantity);
    if (!(numQty > 0)) return setError('Quantity must be greater than 0.');
    const chosenMed = medicines.find((m) => m.id === medicineId);
    if (chosenMed && isIndivisibleUnit(chosenMed.unit) && !Number.isInteger(numQty)) {
      return setError(`Batch quantity for ${chosenMed.unit} must be a whole number.`);
    }
    setBusy(true);
    try {
      await api.addBatch({
        facility_id: facilityId,
        medicine_id: medicineId,
        batch_number: batchNo.trim(),
        quantity: Number(quantity),
        expiry_date: expiryDate,
      });
      onOpenChange(false);
      onSuccess(`Added batch ${batchNo.trim()} (+${quantity} units).`);
    } catch (err) {
      setError(err.message || 'Failed to add stock batch');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      title="Add Inventory Batch"
      subtitle="Adds a new FEFO batch to an existing medicine at a selected facility."
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="batch-fac" className={LABEL_CLS}>
            Facility
          </label>
          <select
            id="batch-fac"
            value={facilityId}
            onChange={(e) => setFacilityId(e.target.value)}
            className={INPUT_CLS}
          >
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="batch-med" className={LABEL_CLS}>
            Medicine Formulation
          </label>
          <select
            id="batch-med"
            value={medicineId}
            onChange={(e) => setMedicineId(e.target.value)}
            className={INPUT_CLS}
          >
            {medicines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.strength}, {m.formulation})
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="batch-num" className={LABEL_CLS}>
              Batch Number *
            </label>
            <input
              id="batch-num"
              required
              value={batchNo}
              onChange={(e) => setBatchNo(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="batch-qty" className={LABEL_CLS}>
              Quantity *
            </label>
            <input
              id="batch-qty"
              type="number"
              min="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
        </div>
        <div>
          <label htmlFor="batch-exp" className={LABEL_CLS}>
            Expiry Date *
          </label>
          <input
            id="batch-exp"
            type="date"
            required
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className={INPUT_CLS}
          />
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
            {busy ? 'Adding...' : 'Add Batch'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

export function AdjustStockModal({ open, onOpenChange, row, onSuccess }) {
  const [delta, setDelta] = useState('10');
  const [reason, setReason] = useState('Cycle count reconciliation');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setDelta('10');
      setReason('Cycle count reconciliation');
      setError('');
    }
  }, [open]);

  if (!row) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const numDelta = Number(delta);
    if (!numDelta || Number.isNaN(numDelta)) return setError('Enter a non-zero adjustment.');
    if (isIndivisibleUnit(row.unit) && !Number.isInteger(numDelta)) {
      return setError(`Stock adjustment for ${row.unit} must be a whole number.`);
    }
    setBusy(true);
    try {
      await api.adjustStock({
        facility_id: row.facility_id,
        medicine_id: row.medicine_id,
        quantity_delta: numDelta,
        reason: reason.trim(),
        confirm: true,
      });
      onOpenChange(false);
      onSuccess(
        `Adjusted ${row.medicine_name} at ${row.facility_code} by ${numDelta > 0 ? '+' : ''}${numDelta} ${row.unit}.`
      );
    } catch (err) {
      setError(err.message || 'Stock adjustment failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      title={`Adjust Stock — ${row.medicine_name}`}
      subtitle={`${row.facility_name} · Current usable: ${row.usable_quantity} ${row.unit}`}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="adj-delta" className={LABEL_CLS}>
            Quantity Change (+ to add, - to deduct)
          </label>
          <input
            id="adj-delta"
            type="number"
            step="1"
            required
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="adj-reason" className={LABEL_CLS}>
            Audit Reason *
          </label>
          <input
            id="adj-reason"
            required
            minLength={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={INPUT_CLS}
          />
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
            {busy ? 'Applying...' : 'Confirm Adjustment'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

export function ConsumeStockModal({ open, onOpenChange, row, onSuccess }) {
  const [qty, setQty] = useState('5');
  const [notes, setNotes] = useState('Routine ward dispensing');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setQty('5');
      setNotes('Routine ward dispensing');
      setError('');
    }
  }, [open]);

  if (!row) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const numQty = Number(qty);
    if (!(numQty > 0)) return setError('Consumed quantity must be positive.');
    if (isIndivisibleUnit(row.unit) && !Number.isInteger(numQty)) {
      return setError(`Dispensed quantity for ${row.unit} must be a whole number.`);
    }
    setBusy(true);
    try {
      await api.consumeStock({
        facility_id: row.facility_id,
        medicine_id: row.medicine_id,
        quantity: numQty,
        notes: notes.trim(),
        confirm: true,
      });
      onOpenChange(false);
      onSuccess(`Recorded ${numQty} ${row.unit} consumed for ${row.medicine_name}.`);
    } catch (err) {
      setError(err.message || 'Failed to record consumption');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      title={`Record Consumption — ${row.medicine_name}`}
      subtitle={`${row.facility_name} · Deducts FEFO from ${row.usable_quantity} ${row.unit} usable stock`}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="cons-qty" className={LABEL_CLS}>
            Quantity Consumed ({row.unit}) *
          </label>
          <input
            id="cons-qty"
            type="number"
            min="1"
            step="1"
            required
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="cons-notes" className={LABEL_CLS}>
            Dispensing Notes
          </label>
          <input
            id="cons-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={INPUT_CLS}
          />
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
            {busy ? 'Recording...' : 'Record Consumption'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

export function EditMetadataModal({ open, onOpenChange, row, onSuccess }) {
  const [safety, setSafety] = useState('');
  const [demand, setDemand] = useState('');
  const [cost, setCost] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && row) {
      setSafety(String(row.safety_stock ?? 0));
      setDemand(row.initial_daily_demand != null ? String(row.initial_daily_demand) : '');
      setCost(String(row.unit_cost ?? 0));
      setError('');
    }
  }, [open, row]);

  if (!row) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.editMedicine(row.medicine_id, {
        facility_id: row.facility_id,
        safety_stock: Number(safety),
        unit_cost: Number(cost),
        initial_daily_demand: demand !== '' ? Number(demand) : null,
        confirm: true,
      });
      onOpenChange(false);
      onSuccess(`Updated metadata for ${row.medicine_name} at ${row.facility_code}.`);
    } catch (err) {
      setError(err.message || 'Failed to update metadata');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      title={`Edit Metadata — ${row.medicine_name}`}
      subtitle={`${row.facility_name} · Unit cost updates apply to session-created medicines.`}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="edit-safety" className={LABEL_CLS}>
            Minimum Safety Stock ({row.unit})
          </label>
          <input
            id="edit-safety"
            type="number"
            min="0"
            required
            value={safety}
            onChange={(e) => setSafety(e.target.value)}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="edit-demand" className={LABEL_CLS}>
            Initial Daily Demand Estimate ({row.unit}/day)
          </label>
          <input
            id="edit-demand"
            type="number"
            min="0"
            step="0.5"
            placeholder="Optional"
            value={demand}
            onChange={(e) => setDemand(e.target.value)}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="edit-cost" className={LABEL_CLS}>
            Unit Cost (₹ INR) — currently {formatINRPrecise(row.unit_cost)}
          </label>
          <input
            id="edit-cost"
            type="number"
            min="0"
            step="0.01"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            className={INPUT_CLS}
          />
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
            {busy ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

export function MovementsModal({ open, onOpenChange, row }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open && row) {
      setLoading(true);
      api
        .getStockMovements({ facility_id: row.facility_id, medicine_id: row.medicine_id })
        .then((res) => setItems(res.items || []))
        .finally(() => setLoading(false));
    }
  }, [open, row]);

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      title={row ? `Stock Movement History — ${row.medicine_name}` : 'Stock Movements'}
      subtitle={row ? `${row.facility_name} · Immutable session audit ledger` : ''}
      wide
    >
      {loading ? (
        <p className="py-8 text-center text-xs text-[#475569]">Loading movements...</p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-xs text-[#475569]">
          No stock movements recorded yet for this SKU in the current session. Perform an
          adjustment, consumption entry, batch addition, or simulated transfer to record ledger
          entries.
        </p>
      ) : (
        <div className="overflow-x-auto rounded border border-[#E2E8F0]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-slate-50 text-[#475569]">
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 text-right font-medium">Delta</th>
                <th className="px-3 py-2 text-right font-medium">Balance</th>
                <th className="px-3 py-2 font-medium">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {items.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 font-medium capitalize">
                    {m.movement_type.replace('_', ' ')}
                  </td>
                  <td
                    className={`px-3 py-2 text-right tabular-nums font-semibold ${
                      m.quantity_delta >= 0 ? 'text-[#047857]' : 'text-[#DC2626]'
                    }`}
                  >
                    {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{m.balance_after}</td>
                  <td className="px-3 py-2 text-[#475569]">{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ModalShell>
  );
}
