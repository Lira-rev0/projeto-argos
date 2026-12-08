import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Pencil, Search, Trash2 } from 'lucide-react';
import {
  api,
  categories,
  money,
  problem,
  statuses,
  when,
  type Customer,
  type Editor,
  type Equipment,
  type Page,
  type Rental,
  type View,
} from './data';
import { AssetIcon, Badge, Blank } from './ui';
type Row = Customer | Equipment | Rental;
type Props = {
  view: Exclude<View, 'overview' | 'sales'>;
  revision: number;
  filter: string;
  filterBy: (s: string) => void;
  edit: (e: Editor) => void;
  inspect: (r: Rental) => void;
  remove: (editor: Editor) => void;
};
export function Catalog({ view, revision, filter, filterBy, edit, inspect, remove }: Props) {
  const [search, setSearch] = useState(''),
    [q, setQ] = useState(''),
    [page, setPage] = useState(1),
    [attempt, retry] = useState(0);
  const [result, setResult] = useState<Page<Row> | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search);
      setPage(1);
    }, 180);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    let live = true;
    setError('');
    setResult(null);
    const query = new URLSearchParams({ q, page: String(page) });
    if (filter) query.set(view === 'rentals' ? 'status' : 'category', filter);
    api<Page<Row>>(view + '?' + query)
      .then((d) => {
        if (!live) return;
        if (!d.items.length && page > 1) setPage(Math.max(1, Math.ceil(d.total / d.size)));
        else setResult(d);
      })
      .catch((e) => {
        if (live) setError(problem(e));
      });
    return () => {
      live = false;
    };
  }, [view, q, page, revision, filter, attempt]);
  const options = view === 'rentals' ? statuses : categories;
  const title =
    view === 'rentals'
      ? 'Todas as reservas'
      : view === 'equipment'
        ? 'Inventário'
        : 'Clientes cadastrados';
  const action = (r: Row): Editor =>
    view === 'equipment'
      ? { kind: view, item: r as Equipment }
      : { kind: 'customers', item: r as Customer };
  return (
    <section className="panel list-panel">
      <div className="panel-head">
        <h2>{title}</h2>
        {result && <span className="count">{result.total}</span>}
      </div>
      <div className="toolbar">
        <label className="search">
          <Search size={17} />
          <input
            aria-label="Pesquisar"
            placeholder={
              view === 'rentals'
                ? 'Buscar cliente ou equipamento…'
                : view === 'equipment'
                  ? 'Buscar nome ou código…'
                  : 'Buscar cliente, e-mail ou telefone…'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {view !== 'customers' && (
          <select
            aria-label="Filtrar"
            value={filter}
            onChange={(e) => {
              setPage(1);
              filterBy(e.target.value);
            }}
          >
            <option value="">
              {view === 'rentals' ? 'Todas as situações' : 'Todas as categorias'}
            </option>
            {Object.entries(options).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
      </div>
      {error ? (
        <p className="error" role="alert">
          {error} <button onClick={() => retry((n) => n + 1)}>Tentar novamente</button>
        </p>
      ) : !result ? (
        <Blank>Buscando registros…</Blank>
      ) : !result.items.length ? (
        <Blank>
          {q || filter ? 'Nenhum resultado para esta busca.' : 'Nenhum cadastro por aqui ainda.'}
        </Blank>
      ) : (
        <>
          <div className="table-wrap" tabIndex={0} aria-label={title}>
            <table>
              <thead>
                <tr>
                  {(view === 'rentals'
                    ? ['Equipamento', 'Cliente', 'Período', 'Situação']
                    : view === 'equipment'
                      ? ['Equipamento', 'Patrimônio', 'Categoria', 'Diária']
                      : ['Cliente', 'E-mail', 'Telefone']
                  ).map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                  <th>
                    <span className="sr">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((r) => (
                  <tr key={r.id}>
                    {'equipment' in r ? (
                      <>
                        <td>
                          <span className="item">
                            <AssetIcon category={r.equipment.category} />
                            <span>
                              <b>{r.equipment.name}</b>
                              <small>{r.equipment.code}</small>
                            </span>
                          </span>
                        </td>
                        <td>{r.customer.name}</td>
                        <td>
                          <span>{when(r.startsAt)}</span>
                          <small>até {when(r.endsAt)}</small>
                        </td>
                        <td>
                          <Badge rental={r} />
                        </td>
                      </>
                    ) : 'category' in r ? (
                      <>
                        <td>
                          <span className="item">
                            <AssetIcon category={r.category} />
                            <b>{r.name}</b>
                          </span>
                        </td>
                        <td>{r.code}</td>
                        <td>{categories[r.category]}</td>
                        <td>{money(r.dailyRate)}</td>
                      </>
                    ) : (
                      <>
                        <td>
                          <b>{r.name}</b>
                        </td>
                        <td>{r.email}</td>
                        <td>{r.phone}</td>
                      </>
                    )}
                    <td>
                      <div className="row-actions">
                        {'equipment' in r ? (
                          <button
                            title="Abrir reserva"
                            aria-label={'Abrir reserva de ' + r.equipment.name}
                            className="icon-btn"
                            onClick={() => inspect(r)}
                          >
                            <Eye size={17} />
                          </button>
                        ) : (
                          <>
                            <button
                              className="icon-btn"
                              aria-label={'Editar ' + r.name}
                              onClick={() => edit(action(r))}
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              className="icon-btn"
                              aria-label={'Excluir ' + r.name}
                              onClick={() => remove(action(r))}
                            >
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>
              {(page - 1) * result.size + 1}–{Math.min(page * result.size, result.total)} de{' '}
              {result.total}
            </span>
            <div>
              <button
                className="icon-btn"
                aria-label="Página anterior"
                disabled={page <= 1}
                onClick={() => setPage((n) => n - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="icon-btn"
                aria-label="Próxima página"
                disabled={page * result.size >= result.total}
                onClick={() => setPage((n) => n + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
