import { useEffect, useState, type FormEvent } from 'react';
import { PackageOpen, CheckCircle2, ShoppingBasket } from 'lucide-react';
import { api, ApiError, choices, money, problem } from './data';
import { Dialog } from './ui';
import './sales.css';

type Product = { id: string; name: string; code: string; unitPrice: number; stock: number };
type Line = { productId: string; quantity: number };
type Order = { requestId: string; items: Line[] };
type Receipt = { id: string; items: (Line & { unitPrice: number; product: { name: string } })[] };
type Shortage = { productId: string; productName: string; available: number };
const pendingKey = 'pending-sale.v1';

// Older versions prefixed draft keys with the product name. Keep the original
// request ID so that a pending operation can be retried safely after an upgrade.
function readDraft<T>(key: string, valid: (draft: T) => boolean): T | null {
  try {
    const source =
      sessionStorage.getItem(key) !== null
        ? key
        : Object.keys(sessionStorage).find((name) => name.substring(name.indexOf('.') + 1) === key);
    if (!source) return null;
    const raw = sessionStorage.getItem(source);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (!valid(draft)) return null;
    if (source !== key) {
      sessionStorage.setItem(key, raw);
      sessionStorage.removeItem(source);
    }
    return draft;
  } catch {
    return null;
  }
}

function loadPending(): Order | null {
  return readDraft<Order>(
    pendingKey,
    (order) =>
      typeof order?.requestId === 'string' &&
      Array.isArray(order.items) &&
      order.items.every(
        (line) => line && typeof line.productId === 'string' && Number.isInteger(line.quantity),
      ),
  );
}

type Entry = { requestId: string; quantity: number };

function loadEntry(key: string | null): Entry | null {
  if (!key) return null;
  return readDraft<Entry>(
    key,
    (entry) =>
      typeof entry?.requestId === 'string' &&
      Number.isInteger(entry.quantity) &&
      entry.quantity > 0,
  );
}

function StockForm({
  product,
  close,
  saved,
}: {
  product: Product | null;
  close: () => void;
  saved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const entryKey = product ? 'pending-entry.v1.' + product.id : null;
  const [entry, setEntry] = useState(() => loadEntry(entryKey));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const quantity = Number(data.get('quantity'));
    setBusy(true);
    try {
      if (product && entryKey) {
        const receipt = entry ?? { requestId: crypto.randomUUID(), quantity };
        sessionStorage.setItem(entryKey, JSON.stringify(receipt));
        setEntry(receipt);
        await api('products/' + product.id + '/entries', 'POST', receipt);
        sessionStorage.removeItem(entryKey);
      } else
        await api('products', 'POST', {
          name: data.get('name'),
          code: data.get('code'),
          unitPrice: Math.round(Number(data.get('price')) * 100),
          stock: quantity,
        });
      saved();
    } catch (error) {
      if (entryKey && error instanceof ApiError && [400, 404, 409].includes(error.status)) {
        sessionStorage.removeItem(entryKey);
        setEntry(null);
      }
      setError(problem(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={product ? 'Repor ' + product.name : 'Cadastrar produto'}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        {!product && (
          <>
            <label>
              Nome do produto
              <input required name="name" minLength={2} maxLength={100} autoFocus />
            </label>
            <div className="form-grid">
              <label>
                Código
                <input
                  required
                  name="code"
                  minLength={2}
                  maxLength={30}
                  pattern="[A-Za-z0-9][A-Za-z0-9_\-]+"
                />
              </label>
              <label>
                Preço unitário (R$)
                <input name="price" type="number" min=".01" step=".01" max="1000000" required />
              </label>
            </div>
          </>
        )}
        <label>
          {product ? 'Unidades recebidas' : 'Estoque inicial'}
          <input
            name="quantity"
            type="number"
            min={product ? 1 : 0}
            max={1000000}
            required
            readOnly={!!entry}
            defaultValue={entry?.quantity ?? (product ? 1 : 0)}
          />
        </label>
        {entry && !busy && (
          <p>Há uma entrada pendente de confirmação. Retome para verificar o recebimento.</p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {entry && !busy ? 'Retomar entrada' : product ? 'Registrar entrada' : 'Salvar produto'}
        </button>
      </form>
    </Dialog>
  );
}
export function SalesDesk() {
  const [products, setProducts] = useState<Product[]>([]),
    [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState('');
  const [pending, setPending] = useState(loadPending);
  const [items, setItems] = useState<Line[]>(() => pending?.items ?? []);
  const [receipt, setReceipt] = useState<Receipt | null>(null),
    [shortage, setShortage] = useState<Shortage | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [editor, setEditor] = useState<Product | 'new' | null>(null);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError('');
    choices<Product>('products')
      .then((rows) => {
        if (current) setProducts(rows);
      })
      .catch((err) => {
        if (current) setLoadError(problem(err));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [revision]);

  function setQuantity(id: string, value: number) {
    setItems((previous) => {
      if (value === 0) return previous.filter((i) => i.productId !== id);
      const line = { productId: id, quantity: value };
      if (previous.some((i) => i.productId === id))
        return previous.map((i) => (i.productId === id ? line : i));
      return [...previous, line];
    });
    setError('');
  }
  async function confirm() {
    if (busy || !items.length) return;
    const order = pending ?? { requestId: crypto.randomUUID(), items };
    setBusy(true);
    setError('');
    try {
      sessionStorage.setItem(pendingKey, JSON.stringify(order));
      setPending(order);
      const result = await api<Receipt>('sales', 'POST', order);
      setReceipt(result);
      setItems([]);
      sessionStorage.removeItem(pendingKey);
      setPending(null);
      refresh((n) => n + 1);
    } catch (err) {
      if (err instanceof ApiError && [400, 404, 409].includes(err.status)) {
        sessionStorage.removeItem(pendingKey);
        setPending(null);
        if (err.status === 409 && err.details.code === 'INSUFFICIENT_STOCK') {
          setShortage({
            productId: err.details.productId,
            productName: err.details.productName,
            available: err.details.available,
          });
          refresh((n) => n + 1);
        } else setError(problem(err));
      } else
        setError(
          'Não foi possível confirmar o resultado. Consulte o mesmo pedido para verificar a venda.',
        );
    } finally {
      setBusy(false);
    }
  }
  if (shortage)
    return (
      <section className="panel sale-outcome" aria-labelledby="sale-result">
        <PackageOpen size={34} aria-hidden="true" />
        <h2
          id="sale-result"
          tabIndex={-1}
          ref={(node) => {
            node?.focus();
          }}
        >
          {shortage.available === 0 ? 'Produto indisponível' : 'Quantidade indisponível'}
        </h2>
        <p>
          {shortage.available === 0 ? (
            <>
              <strong>{shortage.productName}</strong> não se encontra mais disponível.
            </>
          ) : (
            <>
              Saldo disponível de <strong>{shortage.productName}</strong>: {shortage.available}.
            </>
          )}
        </p>
        <p>
          O pedido não foi registrado.{' '}
          {shortage.available === 0
            ? 'Remova o produto para continuar com os outros itens.'
            : 'Ajuste a quantidade para continuar.'}
        </p>
        <button
          className="primary"
          onClick={() => {
            const requested = items.find((i) => i.productId === shortage.productId)!.quantity;
            setQuantity(shortage.productId, Math.min(requested, shortage.available));
            setShortage(null);
          }}
        >
          {shortage.available === 0 ? 'Remover e voltar ao pedido' : 'Ajustar e voltar ao pedido'}
        </button>
      </section>
    );
  if (receipt)
    return (
      <section className="panel sale-outcome">
        <CheckCircle2 size={34} />
        <h2
          tabIndex={-1}
          ref={(node) => {
            node?.focus();
          }}
        >
          Venda confirmada
        </h2>
        <small>Pedido {receipt.id}</small>
        <ul>
          {receipt.items.map((i) => (
            <li key={i.productId}>
              {i.product.name} · {i.quantity} × {money(i.unitPrice)}
            </li>
          ))}
        </ul>
        <strong>
          Total {money(receipt.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0))}
        </strong>
        <button className="primary" onClick={() => setReceipt(null)}>
          Nova venda
        </button>
      </section>
    );
  const locked = busy || !!pending;
  const catalog = new Map(products.map((p) => [p.id, p]));
  return (
    <div className="sale-layout">
      <section className="panel sale-panel">
        <div className="sale-title">
          <h2>Consumíveis</h2>
          <button className="secondary" onClick={() => setEditor('new')}>
            Cadastrar produto
          </button>
        </div>
        {loadError ? (
          <p role="alert">
            {loadError}{' '}
            <button className="secondary" onClick={() => refresh((n) => n + 1)}>
              Recarregar produtos
            </button>
          </p>
        ) : loading ? (
          <p role="status">Carregando estoque…</p>
        ) : !products.length ? (
          <p>Cadastre o primeiro produto para iniciar o estoque.</p>
        ) : (
          <ul className="sale-list">
            {products.map((p) => {
              const count = items.find((i) => i.productId === p.id)?.quantity ?? 0;
              return (
                <li key={p.id}>
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {p.code} · {money(p.unitPrice)} ·{' '}
                      {p.stock === 0 ? 'Esgotado' : p.stock + ' em estoque'}
                    </small>
                  </div>
                  <div className="sale-buttons">
                    <button
                      className="secondary"
                      aria-label={'Repor ' + p.name}
                      onClick={() => setEditor(p)}
                    >
                      Repor
                    </button>
                    <button
                      className="secondary"
                      aria-label={'Adicionar ' + p.name}
                      disabled={
                        locked ||
                        count >= Math.min(p.stock, 1000000) ||
                        (!count && items.length >= 50)
                      }
                      onClick={() => setQuantity(p.id, count + 1)}
                    >
                      Adicionar
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="panel sale-panel">
        <div className="sale-title">
          <h2>Pedido de venda</h2>
          <ShoppingBasket size={22} />
        </div>
        {items.length === 0 ? (
          <p>Adicione um produto ao pedido.</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void confirm();
            }}
          >
            <ul className="sale-list">
              {items.map((line) => {
                const p = catalog.get(line.productId);
                return (
                  <li key={line.productId}>
                    <div>
                      <strong>{p?.name ?? line.productId}</strong>
                      {p && <small>{money(p.unitPrice)} por unidade</small>}
                    </div>
                    <div className="sale-buttons">
                      <input
                        aria-label={'Quantidade de ' + (p?.name ?? line.productId)}
                        type="number"
                        required
                        min={1}
                        max={1000000}
                        value={line.quantity}
                        disabled={locked}
                        onChange={(e) => {
                          const n = e.target.valueAsNumber;
                          if (Number.isSafeInteger(n) && n > 0 && n <= 1000000)
                            setQuantity(line.productId, n);
                        }}
                      />
                      <button
                        type="button"
                        className="secondary"
                        aria-label={'Remover ' + (p?.name ?? line.productId)}
                        disabled={locked}
                        onClick={() => setQuantity(line.productId, 0)}
                      >
                        Remover
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {items.every((i) => catalog.has(i.productId)) && (
              <strong>
                Total{' '}
                {money(
                  items.reduce(
                    (sum, i) => sum + i.quantity * catalog.get(i.productId)!.unitPrice,
                    0,
                  ),
                )}
              </strong>
            )}
            {pending && !busy && <p>Há uma confirmação em aberto para este pedido.</p>}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy || (!pending && (loading || !!loadError))}>
              {busy ? 'Confirmando…' : pending ? 'Retomar confirmação' : 'Confirmar venda'}
            </button>
          </form>
        )}
      </section>
      {editor && (
        <StockForm
          product={editor === 'new' ? null : editor}
          close={() => setEditor(null)}
          saved={() => {
            setEditor(null);
            refresh((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
