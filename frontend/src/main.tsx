import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Box,
  CalendarDays,
  CheckCircle2,
  LayoutDashboard,
  LogOut,
  Plus,
  UsersRound,
  ShoppingBasket,
} from 'lucide-react';
import '@fontsource-variable/dm-sans/wght.css';
import './style.css';
import { api, problem, type Editor, type Rental, type User, type View } from './data';
import { Brand, Dialog } from './ui';
import { Dashboard } from './dashboard';
import { Catalog } from './catalog';
import { EditDialog } from './edit';
import { RentalDetails } from './details';

import { SalesDesk } from './sales';

const sections = {
  overview: { name: 'Visão geral', title: 'Painel de locações', icon: LayoutDashboard },
  rentals: { name: 'Reservas', title: 'Reservas', icon: CalendarDays },
  equipment: { name: 'Equipamentos', title: 'Equipamentos', icon: Box },
  sales: { name: 'Vendas', title: 'Estoque e vendas', icon: ShoppingBasket },
  customers: { name: 'Clientes', title: 'Clientes', icon: UsersRound },
};
function route() {
  const [path, filter = ''] = location.hash.slice(1).split('/');
  return { view: (Object.hasOwn(sections, path) ? path : 'overview') as View, filter };
}
function Access({ setup, enter }: { setup: boolean; enter: (u: User) => void }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      enter(
        await api<User>('auth/' + (setup ? 'setup' : 'login'), 'POST', Object.fromEntries(fields)),
      );
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="access">
      <section className="access-box">
        <div className="access-brand">
          <Brand />
        </div>
        <div className="access-content">
          <h1>{setup ? 'Configurar locadora' : 'Entrar na locadora'}</h1>
          <p>
            {setup
              ? 'Crie o acesso do operador para gerenciar a locadora.'
              : 'Use sua senha de operador para continuar.'}
          </p>
          <form onSubmit={submit}>
            {setup && (
              <label>
                Nome do operador
                <input
                  autoComplete="name"
                  name="name"
                  required
                  minLength={2}
                  maxLength={80}
                  autoFocus
                />
              </label>
            )}
            <label>
              {setup ? 'Criar senha' : 'Senha'}
              <input
                type="password"
                name="password"
                required
                minLength={setup ? 10 : 1}
                maxLength={128}
                autoComplete={setup ? 'new-password' : 'current-password'}
              />
            </label>
            {setup && <small>Use pelo menos 10 caracteres.</small>}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy ? 'Aguarde…' : setup ? 'Criar acesso' : 'Entrar'}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
function App() {
  const [session, setSession] = useState<{ user: User | null; needsSetup: boolean } | null>(null),
    [bootError, setBootError] = useState('');
  const [path, setPath] = useState(route),
    [editor, setEditor] = useState<Editor | null>(null),
    [details, inspect] = useState<Rental | null>(null),
    [deletion, setDeletion] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState(false),
    [deleteError, setDeleteError] = useState('');
  const [revision, setRevision] = useState(0),
    [notice, setNotice] = useState('');
  function boot() {
    setBootError('');
    api<{ user: User | null; needsSetup: boolean }>('auth/session')
      .then(setSession)
      .catch((e) => setBootError(problem(e)));
  }
  useEffect(() => {
    boot();
    const nav = () => setPath(route());
    const end = () => {
      setEditor(null);
      inspect(null);
      setDeletion(null);
      setSession({ user: null, needsSetup: false });
    };
    window.addEventListener('hashchange', nav);
    window.addEventListener('session-ended', end);
    return () => {
      window.removeEventListener('hashchange', nav);
      window.removeEventListener('session-ended', end);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  function navigate(view: View, filter = '') {
    location.hash = view + (filter ? '/' + filter : '');
  }
  function finish(message: string) {
    setEditor(null);
    inspect(null);
    setDeletion(null);
    setRevision((v) => v + 1);
    setNotice(message);
  }
  async function remove() {
    if (!deletion?.item || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await api(deletion.kind + '/' + deletion.item.id, 'DELETE');
      finish('Cadastro excluído.');
    } catch (e) {
      setDeleteError(problem(e));
    } finally {
      setDeleting(false);
    }
  }
  if (!session)
    return (
      <main className="access">
        <div className="access-content">
          {bootError ? (
            <>
              <p role="alert">{bootError}</p>
              <button className="primary" onClick={boot}>
                Tentar novamente
              </button>
            </>
          ) : (
            'Carregando locadora…'
          )}
        </div>
      </main>
    );
  if (!session.user)
    return (
      <Access
        setup={session.needsSetup}
        enter={(user) => setSession({ user, needsSetup: false })}
      />
    );
  const view = path.view;
  return (
    <div className="shell">
      <a
        className="skip"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Pular para o conteúdo
      </a>
      <aside>
        <div className="sidebar-top">
          <Brand />
        </div>
        <nav aria-label="Menu principal">
          {Object.entries(sections).map(([key, { name, icon: Icon }]) => (
            <a href={'#' + key} key={key} aria-current={key === view ? 'page' : undefined}>
              <Icon size={19} />
              <span>{name}</span>
            </a>
          ))}
        </nav>
        <div className="operator">
          <span className="avatar">{session.user.name.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{session.user.name}</strong>
            <small>Operador</small>
          </div>
          <button
            aria-label="Sair"
            className="logout"
            onClick={async () => {
              try {
                await api('auth/logout', 'POST');
                setSession({ user: null, needsSetup: false });
                setNotice('');
              } catch (e) {
                setNotice(problem(e));
              }
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="workspace" id="main-content" tabIndex={-1}>
        <header>
          <div className="date">
            <span className="date-line" />
            {new Date().toLocaleDateString('pt-BR', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </div>
          <div className="title-row">
            <h1>{sections[view].title}</h1>
            {view !== 'sales' && (
              <button
                className="primary"
                onClick={() => setEditor({ kind: view === 'overview' ? 'rentals' : view })}
              >
                <Plus size={18} />
                {view === 'equipment'
                  ? 'Novo equipamento'
                  : view === 'customers'
                    ? 'Novo cliente'
                    : 'Nova reserva'}
              </button>
            )}
          </div>
        </header>
        {view === 'sales' ? (
          <SalesDesk />
        ) : view === 'overview' ? (
          <Dashboard revision={revision} navigate={navigate} inspect={inspect} />
        ) : (
          <Catalog
            key={view}
            view={view}
            filter={path.filter}
            filterBy={(s) => navigate(view, s)}
            revision={revision}
            edit={setEditor}
            inspect={inspect}
            remove={(e) => {
              setDeleteError('');
              setDeletion(e);
            }}
          />
        )}
      </main>
      {editor && (
        <EditDialog
          editor={editor}
          close={() => setEditor(null)}
          saved={() => finish(editor.kind === 'rentals' ? 'Reserva salva.' : 'Cadastro salvo.')}
        />
      )}
      {details && (
        <RentalDetails
          r={details}
          close={() => inspect(null)}
          edit={() => {
            setEditor({ kind: 'rentals', item: details });
            inspect(null);
          }}
          done={() => finish('Reserva atualizada.')}
        />
      )}
      {deletion?.item && (
        <Dialog
          title="Excluir cadastro"
          close={() => {
            if (!deleting) setDeletion(null);
          }}
        >
          <div className="detail-body">
            <p>
              Excluir <strong>{'name' in deletion.item ? deletion.item.name : ''}</strong> do
              cadastro?
            </p>
            {deleteError && (
              <p className="error" role="alert">
                {deleteError}
              </p>
            )}
            <div className="dialog-foot">
              <button className="secondary" disabled={deleting} onClick={() => setDeletion(null)}>
                Voltar
              </button>
              <button className="danger" disabled={deleting} onClick={remove}>
                Excluir cadastro
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {notice && (
        <div className="toast" role="status">
          <CheckCircle2 size={17} />
          {notice}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
