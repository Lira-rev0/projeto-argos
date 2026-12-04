# Acervo · Locadora de equipamentos

Aplicação de balcão para uma locadora audiovisual. O operador consulta o inventário, cadastra clientes, reserva uma unidade por período e acompanha retiradas e devoluções. A tela inicial reúne a fila de retiradas, o material em circulação e as devoluções atrasadas.

![Painel da locadora com dados de demonstração](docs/demo/painel.png)

## Executar no computador

Requisitos: Node.js 24 e Docker com Compose. A configuração gera uma senha aleatória para o banco e preserva um arquivo `.env` existente.

```sh
npm run setup
docker compose up --build -d --wait
docker compose exec app npm run seed
```

Abra [a locadora local](http://localhost:3417). No primeiro acesso, escolha o nome e a senha do operador. A carga demonstrativa é opcional e usa contatos fictícios. Executá-la novamente preserva os registros existentes. Os dados ficam no volume `acervo-locadora_dados`. Para parar a aplicação, execute `docker compose stop`. Para retomá-la, use `docker compose up -d --wait`.

## Fluxo para demonstração

1. Em **Equipamentos**, cadastre uma unidade com código próprio, categoria e valor da diária. Em **Clientes**, cadastre o contato responsável.
2. Em **Reservas**, escolha o período. O formulário mostra as unidades disponíveis e a diária que será gravada na reserva. A consulta considera outras reservas no mesmo intervalo.
3. Abra a reserva e registre a retirada dentro do período contratado. O equipamento aparece em **Devoluções previstas**. A devolução encerra a locação e registra o horário real.
4. Para reagendar, edite uma reserva que aguarda retirada. Para desistências, confirme o cancelamento. O horário é liberado e o registro continua disponível no filtro **Cancelada**.
5. Para reproduzir uma disputa entre dois atendimentos, execute a suíte de integração. Ela envia duas requisições em paralelo, confere as respostas `201` e `409` e conta as linhas gravadas no PostgreSQL.

[Visualizar o painel no celular](docs/demo/celular.png)

## Regras de locação

- Cada equipamento representa uma unidade física e possui patrimônio único. Cada cliente tem um endereço de e-mail único.
- Reservas vigentes usam o intervalo `[início, fim)`. Uma retirada às 14h pode suceder uma devolução prevista para as 14h. O banco rejeita sobreposição da mesma unidade nas situações `RESERVED` e `OUT`.
- A retirada exige reserva ativa e horário dentro do período previsto. Um equipamento em atraso continua em poder do cliente. A próxima retirada depende do registro da devolução anterior.
- A diária é armazenada em centavos e copiada para a reserva. Uma alteração de preço no inventário preserva a diária contratada. A troca de unidade durante o reagendamento aplica a diária da nova unidade.
- Reservas canceladas e devolvidas permanecem no histórico. Uma chave estrangeira protege os cadastros utilizados em locações. Cadastros sem vínculo podem ser excluídos pela interface.
- A API recebe datas ISO 8601 com fuso e grava `timestamptz`. A interface converte entre o horário local do navegador e a API.

## Arquitetura

Um processo NestJS serve a API REST e o frontend React compilado pelo Vite na mesma origem. O código TypeScript fica em `backend/src` e `frontend/src`. O Prisma cuida da persistência. A migração SQL em `prisma/migrations` cria também duas garantias específicas do PostgreSQL.

| Decisão                                               | Efeito                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Restrição de exclusão GiST com `btree_gist`           | Impede períodos sobrepostos para a mesma unidade, inclusive em gravações concorrentes.                                                                                                                  |
| Índice único parcial para unidades com situação `OUT` | Impede duas retiradas físicas simultâneas da mesma unidade, inclusive quando a primeira locação está atrasada.                                                                                          |
| Transações e atualização condicionada à situação      | Uma segunda tentativa de retirar ou devolver o mesmo item recebe conflito.                                                                                                                              |
| Sessão opaca de 12 horas                              | O navegador recebe cookie `HttpOnly` e `SameSite=Strict`. O banco armazena o hash do token e uma senha derivada com scrypt e sal individual.                                                            |
| Aplicação local com um operador                       | O primeiro acesso configura a conta. As portas são publicadas apenas na interface de loopback. O acesso compartilhado pela internet exige provisionamento de operador e HTTPS com `COOKIE_SECURE=true`. |

## API

Os caminhos abaixo têm prefixo `/api`. A sessão é obrigatória nas rotas operacionais.

| Recurso                    | Operações                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/auth`                    | `GET /session`, `POST /setup`, `POST /login`, `POST /logout`                                                                                 |
| `/customers`, `/equipment` | `GET` e `POST` na coleção. `GET`, `PUT` e `DELETE` em `/:id`.                                                                                |
| `/rentals`                 | Listar, criar, consultar e editar. `DELETE /:id` cancela. `PATCH /:id/pickup` registra a retirada. `PATCH /:id/return` registra a devolução. |
| `/overview`, `/health`     | Resumo operacional e verificação de conectividade com o banco.                                                                               |

Listas aceitam `q`, `page` e `size`, com até 100 registros por página. Reservas admitem filtro `status`. Equipamentos admitem `category` e um período `from` e `to`. O parâmetro `except` permite desconsiderar a própria reserva no formulário de reagendamento. A API verifica o conflito novamente na gravação.

## Desenvolvimento e testes

Para desenvolver com Node no host e PostgreSQL no Docker:

```sh
npm run setup
docker compose up -d --wait db
npm ci
npm run build
npm run migrate
npm run seed
npm start
```

A execução pelo host usa a mesma porta da aplicação empacotada. Caso ela já esteja ocupada pelo Compose, pare apenas o serviço `app` antes de executar `npm start`. Para desenvolvimento visual, rode `npm run dev:web` em outro terminal com a API em execução. O Vite encaminha as chamadas `/api` ao backend.

```sh
npm run format:check
npm run build
npx playwright install chromium --only-shell
npm run test:all
```

A suíte cria um banco temporário para cada grupo de testes usando a conexão configurada em `DATABASE_URL`. O usuário do PostgreSQL de desenvolvimento precisa de permissão para criar bancos. Cada suíte aplica a migração real e remove apenas o banco temporário criado por ela. Os dados de operação ficam no banco original.

- `npm test` executa Jest e Supertest para autenticação, CRUD, integridade, concorrência e transições.
- `npm run test:e2e` executa os fluxos de navegador com Playwright em resoluções desktop e móvel.
- `npm run test:demo` executa os dois grupos e atualiza as imagens de demonstração em `docs/demo`.
- `.github/workflows/ci.yml` configura as verificações de formatação, compilação e testes para pushes e pull requests.
