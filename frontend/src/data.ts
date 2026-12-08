export const statuses = {
  RESERVED: 'Reservada',
  OUT: 'Em locação',
  RETURNED: 'Devolvida',
  CANCELED: 'Cancelada',
} as const;
export const categories = {
  CAMERA: 'Câmera',
  LENS: 'Objetiva',
  AUDIO: 'Áudio',
  LIGHT: 'Iluminação',
  PROJECTION: 'Projeção',
  OTHER: 'Acessório',
} as const;
export type Status = keyof typeof statuses;
export type Category = keyof typeof categories;
export type View = 'overview' | 'rentals' | 'equipment' | 'customers' | 'sales';
export type Customer = { id: string; name: string; email: string; phone: string };
export type Equipment = {
  id: string;
  name: string;
  code: string;
  category: Category;
  dailyRate: number;
};
export type Rental = {
  id: string;
  startsAt: string;
  endsAt: string;
  pickedUpAt: string | null;
  returnedAt: string | null;
  status: Status;
  rateAtRental: number;
  customer: Customer;
  equipment: Equipment;
};
export type Overview = {
  equipment: number;
  customers: number;
  reserved: number;
  out: number;
  overdue: number;
  pickups: Rental[];
  returns: Rental[];
};
export type Page<T> = { items: T[]; total: number; page: number; size: number };
export type Editor =
  | { kind: 'customers'; item?: Customer }
  | { kind: 'equipment'; item?: Equipment }
  | { kind: 'rentals'; item?: Rental };
export type User = { name: string };
type ProblemDetails = { message?: string } & (
  | { code?: undefined }
  | { code: 'INSUFFICIENT_STOCK'; productId: string; productName: string; available: number }
);
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly details: ProblemDetails,
  ) {
    super(details.message || 'Não foi possível concluir a operação.');
  }
}
export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/' + path, {
      method,
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new Error('Falha de conexão. Tente novamente.');
  }
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('auth/'))
      window.dispatchEvent(new Event('session-ended'));
    const problem = await response.json().catch(() => ({}));
    throw new ApiError(response.status, problem);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
export async function choices<T>(path: string) {
  const join = path.includes('?') ? '&' : '?';
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const result = await api<Page<T>>(path + join + 'size=100&page=' + page);
    rows.push(...result.items);
    if (rows.length >= result.total || result.items.length < 100) return rows;
  }
}
export const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const when = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date));
export function localInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const problem = (e: unknown) => (e instanceof Error ? e.message : 'Falha inesperada.');
