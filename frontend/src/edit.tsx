import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  categories,
  choices,
  localInput,
  money,
  problem,
  type Customer,
  type Editor,
  type Equipment,
} from './data';
import { Dialog } from './ui';
type Props = { editor: Editor; close: () => void; saved: () => void };
function instant(value: string, original?: string) {
  if (original && value === localInput(new Date(original))) return original;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}
export function EditDialog({ editor, close, saved }: Props) {
  const rental = editor.kind === 'rentals' ? editor.item : undefined;
  const [from, setFrom] = useState(localInput(rental ? new Date(rental.startsAt) : new Date()));
  const [to, setTo] = useState(
    localInput(rental ? new Date(rental.endsAt) : new Date(Date.now() + 86400000)),
  );
  const [units, setUnits] = useState<Equipment[]>([]),
    [people, setPeople] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState(rental?.customer.id || ''),
    [unit, setUnit] = useState(rental?.equipment.id || '');
  const [optionsBusy, setOptionsBusy] = useState(editor.kind === 'rentals'),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(''),
    [loadError, setLoadError] = useState(''),
    [attempt, retry] = useState(0);
  const startsAt = instant(from, rental?.startsAt);
  const endsAt = instant(to, rental?.endsAt);
  const validPeriod = Boolean(startsAt && endsAt && startsAt < endsAt);
  useEffect(() => {
    if (editor.kind !== 'rentals') return;
    let live = true;
    setOptionsBusy(true);
    setLoadError('');
    setUnits([]);
    if (!validPeriod) {
      setOptionsBusy(false);
      return;
    }
    const query = new URLSearchParams({
      from: startsAt,
      to: endsAt,
    });
    if (rental) query.set('except', rental.id);
    Promise.all([choices<Customer>('customers'), choices<Equipment>('equipment?' + query)])
      .then(([c, e]) => {
        if (!live) return;
        setPeople(c);
        setUnits(e);
        setUnit((old) => (e.some((x) => x.id === old) ? old : ''));
      })
      .catch((e) => {
        if (live) setLoadError(problem(e));
      })
      .finally(() => {
        if (live) setOptionsBusy(false);
      });
    return () => {
      live = false;
    };
  }, [startsAt, endsAt, rental, editor.kind, validPeriod, attempt]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    const d = new FormData(e.currentTarget);
    const field = (key: string) => String(d.get(key) ?? '').trim();
    try {
      let body: unknown;
      if (editor.kind === 'customers')
        body = { name: field('name'), email: field('email'), phone: field('phone') };
      else if (editor.kind === 'equipment')
        body = {
          name: field('name'),
          code: field('code'),
          category: field('category'),
          dailyRate: Math.round(Number(field('rate').replace(',', '.')) * 100),
        };
      else
        body = {
          equipmentId: unit,
          customerId: customer,
          startsAt,
          endsAt,
        };
      await api(
        editor.kind + (editor.item ? '/' + editor.item.id : ''),
        editor.item ? 'PUT' : 'POST',
        body,
      );
      saved();
    } catch (e) {
      setError(problem(e));
      if (editor.kind === 'rentals') retry((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  const editing = !!editor.item;
  const title =
    editor.kind === 'rentals'
      ? editing
        ? 'Editar reserva'
        : 'Nova reserva'
      : editor.kind === 'customers'
        ? editing
          ? 'Editar cliente'
          : 'Novo cliente'
        : editing
          ? 'Editar equipamento'
          : 'Novo equipamento';
  return (
    <Dialog
      title={title}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        {editor.kind === 'customers' && (
          <>
            <label>
              Nome do cliente
              <input
                name="name"
                required
                minLength={2}
                maxLength={100}
                defaultValue={editor.item?.name}
              />
            </label>
            <label>
              E-mail
              <input
                name="email"
                type="email"
                required
                maxLength={254}
                defaultValue={editor.item?.email}
              />
            </label>
            <label>
              Telefone
              <input
                name="phone"
                type="tel"
                required
                minLength={8}
                maxLength={24}
                defaultValue={editor.item?.phone}
              />
            </label>
          </>
        )}
        {editor.kind === 'equipment' && (
          <>
            <label>
              Nome do equipamento
              <input
                name="name"
                required
                minLength={2}
                maxLength={100}
                defaultValue={editor.item?.name}
              />
            </label>
            <div className="form-grid">
              <label>
                Código de patrimônio
                <input
                  name="code"
                  required
                  pattern="[A-Za-z0-9][A-Za-z0-9_\-]{1,29}"
                  maxLength={30}
                  defaultValue={editor.item?.code}
                />
              </label>
              <label>
                Categoria
                <select name="category" defaultValue={editor.item?.category || 'CAMERA'}>
                  {Object.entries(categories).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Diária (R$)
              <input
                name="rate"
                type="number"
                required
                min="0.01"
                step="0.01"
                max="1000000"
                defaultValue={editor.item ? editor.item.dailyRate / 100 : undefined}
              />
            </label>
          </>
        )}
        {editor.kind === 'rentals' && (
          <>
            <div className="form-grid">
              <label>
                Retirada prevista
                <input
                  required
                  type="datetime-local"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                Devolução prevista
                <input
                  required
                  type="datetime-local"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
            </div>
            {!validPeriod && (
              <p className="error" role="alert">
                Informe um período com o fim depois do início.
              </p>
            )}
            <label>
              Equipamento disponível
              <select
                value={unit}
                required
                disabled={optionsBusy || !validPeriod}
                onChange={(e) => setUnit(e.target.value)}
              >
                <option value="">
                  {optionsBusy ? 'Consultando…' : 'Selecione um equipamento'}
                </option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} · {u.name}
                  </option>
                ))}
              </select>
            </label>
            {validPeriod && !optionsBusy && !loadError && !units.length && (
              <p className="hint">Nenhum equipamento disponível nesse período.</p>
            )}
            <label>
              Cliente
              <select required value={customer} onChange={(e) => setCustomer(e.target.value)}>
                <option value="">Selecione um cliente</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {!optionsBusy && !loadError && validPeriod && !people.length && (
              <p className="hint">Cadastre um cliente na seção Clientes para reservar.</p>
            )}
            {unit && units.some((u) => u.id === unit) && (
              <p className="quote">
                Diária da reserva{' '}
                <strong>
                  {money(
                    rental?.equipment.id === unit
                      ? rental.rateAtRental
                      : units.find((u) => u.id === unit)!.dailyRate,
                  )}
                </strong>
              </p>
            )}
            {loadError && (
              <div role="alert" className="error">
                {loadError}{' '}
                <button className="text-btn" type="button" onClick={() => retry((n) => n + 1)}>
                  Tentar novamente
                </button>
              </div>
            )}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-foot">
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            Fechar
          </button>
          <button
            className="primary"
            disabled={
              busy ||
              optionsBusy ||
              (editor.kind === 'rentals' && (!unit || !customer || !validPeriod || !!loadError))
            }
          >
            {busy
              ? 'Salvando…'
              : editor.kind === 'rentals' && !editing
                ? 'Confirmar reserva'
                : 'Salvar'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
