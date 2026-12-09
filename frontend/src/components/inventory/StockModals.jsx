import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { api } from '../../services/api';
import { formatINRPrecise } from '../../utils/format';
import { Button } from '../ui/Button';
import { ModalShell } from './ModalShell';
import {
  defaultExpiry,
  isIndivisibleUnit,
  MODAL_INPUT_CLS,
  MODAL_LABEL_CLS,
} from './inventoryConfig';

/**
 * Modal form for adding a new FEFO inventory batch to an existing medicine and facility.
 */
export function AddBatchModal({ open, onOpenChange, facilities, medicines, prefill, onSuccess }) {
  const [facilityId, setFacilityId] = useState(prefill?.facility_id || facilities[0]?.id || 'FAC-01');
  const [medicineId, setMedicineId] = useState(prefill?.medicine_id || medicines[0]?.id || '');
  const [batchNo, setBatchNo] = useState('');
  const [quantity, setQuantity] = useState('50');
  const [expiryDate, setExpiryDate] = useState(defaultExpiry(150));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFacilityId(prefill?.facility_id || facilities[0]?.id || 'FAC-01');
    setMedicineId(prefill?.medicine_id || medicines[0]?.id || '');
    setBatchNo(`BAT-${Math.random().toString(36).slice(2, 7).toUpperCase()}`);
    setError('');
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
          <label htmlFor="batch-fac" className={MODAL_LABEL_CLS}>
            Facility
          </label>
          <select
            id="batch-fac"
            value={facilityId}
            onChange={(e) => setFacilityId(e.target.value)}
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
          <label htmlFor="batch-med" className={MODAL_LABEL_CLS}>
            Medicine Formulation
          </label>
          <select
            id="batch-med"
            value={medicineId}
            onChange={(e) => setMedicineId(e.target.value)}
            className={MODAL_INPUT_CLS}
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
            <label htmlFor="batch-num" className={MODAL_LABEL_CLS}>
              Batch Number *
            </label>
            <input
              id="batch-num"
              required
              value={batchNo}
              onChange={(e) => setBatchNo(e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="batch-qty" className={MODAL_LABEL_CLS}>
              Quantity *
            </label>
            <input
              id="batch-qty"
              type="number"
              min="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
        </div>
        <div>
          <label htmlFor="batch-exp" className={MODAL_LABEL_CLS}>
            Expiry Date *
          </label>
          <input
            id="batch-exp"
            type="date"
            required
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className={MODAL_INPUT_CLS}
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

/**
 * Modal form for recording cycle-count stock adjustments with audit reasons.
 */
export function AdjustStockModal({ open, onOpenChange, row, onSuccess }) {
  const [delta, setDelta] = useState('10');
  const [reason, setReason] = useState('Cycle count reconciliation');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDelta('10');
    setReason('Cycle count reconciliation');
    setError('');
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
          <label htmlFor="adj-delta" className={MODAL_LABEL_CLS}>
            Quantity Change (+ to add, - to deduct)
          </label>
          <input
            id="adj-delta"
            type="number"
            step="1"
            required
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            className={MODAL_INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="adj-reason" className={MODAL_LABEL_CLS}>
            Audit Reason *
          </label>
          <input
            id="adj-reason"
            required
            minLength={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={MODAL_INPUT_CLS}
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

/**
 * Modal form for recording FEFO ward dispensing and consumption.
 */
export function ConsumeStockModal({ open, onOpenChange, row, onSuccess }) {
  const [qty, setQty] = useState('5');
  const [notes, setNotes] = useState('Routine ward dispensing');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQty('5');
    setNotes('Routine ward dispensing');
    setError('');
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
          <label htmlFor="cons-qty" className={MODAL_LABEL_CLS}>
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
            className={MODAL_INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="cons-notes" className={MODAL_LABEL_CLS}>
            Dispensing Notes
          </label>
          <input
            id="cons-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={MODAL_INPUT_CLS}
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

/**
 * Modal form for editing safety stock, demand estimates, and unit cost metadata.
 */
export function EditMetadataModal({ open, onOpenChange, row, onSuccess }) {
  const [safety, setSafety] = useState('');
  const [demand, setDemand] = useState('');
  const [cost, setCost] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !row) return;
    setSafety(String(row.safety_stock ?? 0));
    setDemand(row.initial_daily_demand != null ? String(row.initial_daily_demand) : '');
    setCost(String(row.unit_cost ?? 0));
    setError('');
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
          <label htmlFor="edit-safety" className={MODAL_LABEL_CLS}>
            Minimum Safety Stock ({row.unit})
          </label>
          <input
            id="edit-safety"
            type="number"
            min="0"
            required
            value={safety}
            onChange={(e) => setSafety(e.target.value)}
            className={MODAL_INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="edit-demand" className={MODAL_LABEL_CLS}>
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
            className={MODAL_INPUT_CLS}
          />
        </div>
        <div>
          <label htmlFor="edit-cost" className={MODAL_LABEL_CLS}>
            Unit Cost (₹ INR) — currently {formatINRPrecise(row.unit_cost)}
          </label>
          <input
            id="edit-cost"
            type="number"
            min="0"
            step="0.01"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            className={MODAL_INPUT_CLS}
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

/**
 * Audit modal showing session stock movement history for an inventory SKU.
 */
export function MovementsModal({ open, onOpenChange, row }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !row) return undefined;
    let cancelled = false;
    setLoading(true);
    api
      .getStockMovements({ facility_id: row.facility_id, medicine_id: row.medicine_id })
      .then((res) => {
        if (!cancelled) setItems(res.items || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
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
          No stock movements recorded yet for this SKU in the current session. Perform an adjustment,
          consumption entry, batch addition, or simulated transfer to record ledger entries.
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
