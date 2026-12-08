# Acervo · Locadora de equipamentos

Aplicação de balcão para uma locadora audiovisual. O operador reserva equipamentos por período, acompanha retiradas e devoluções e vende consumíveis do estoque.

## Quem fica com o último cartão SD?

Dois atendimentos montam um pedido com o mesmo cartão SD. Resta uma unidade. Quando ambos confirmam, uma venda recebe um recibo (`201`) e o saldo chega a zero. O outro atendente vê **Produto indisponível** (`409`) e pode remover o cartão e seguir com os demais itens.

![O balcão identifica o cartão SD esgotado e permite voltar ao pedido](docs/demo/produto-indisponivel.png)

No PostgreSQL, a baixa verifica o saldo na própria atualização. O pedido, seus itens e a baixa são gravados na mesma transação. Se a gravação de um item falhar, o banco desfaz a venda inteira. Se a venda for confirmada e a resposta se perder, o reenvio com a mesma chave recupera o recibo original.

O teste de integração segura a linha do produto até as duas conexões chegarem à disputa. Ao liberá-la, confere as duas respostas, o saldo final e a existência de uma única venda. [Teste da última unidade](tests/api.test.cjs#L301) · [Teste de rollback](tests/api.test.cjs#L354) · [Fluxo no navegador](tests/browser.spec.cjs#L137)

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

[Painel da locadora](docs/demo/painel.png) · [Painel no celular](docs/demo/celular.png)

## Regras de locação

- Cada equipamento representa uma unidade física e possui patrimônio único. Cada cliente tem um endereço de e-mail único.
- Reservas vigentes usam o intervalo `[início, fim)`. Uma retirada às 14h pode suceder uma devolução prevista para as 14h. O banco rejeita sobreposição da mesma unidade nas situações `RESERVED` e `OUT`.
- **Próximas retiradas** lista até seis reservas com o fim ainda no futuro, incluindo aquelas cuja janela já começou. Uma reserva vencida sem retirada continua no filtro **Reservada** e no total de reservas em aberto para consulta ou reagendamento.
- A retirada exige reserva ativa e horário dentro do período previsto. Um equipamento em atraso continua em poder do cliente. A próxima retirada depende do registro da devolução anterior.
- A diária é armazenada em centavos e copiada para a reserva. Uma alteração de preço no inventário preserva a diária contratada. A troca de unidade durante o reagendamento aplica a diária da nova unidade.
- Reservas canceladas e devolvidas permanecem no histórico. Uma chave estrangeira protege os cadastros utilizados em locações. Cadastros sem vínculo podem ser excluídos pela interface.
- A API recebe datas ISO 8601 com fuso e grava `timestamptz`. A interface converte entre o horário local do navegador e a API.

## Estoque e vendas de consumíveis

Em **Vendas**, cadastre um produto com código, preço unitário e estoque inicial. Use **Repor** para registrar entradas e **Adicionar** para montar um pedido de balcão. A confirmação emite um recibo com as quantidades e os preços praticados. Se outra venda esgotar um item, a tela identifica o produto e permite removê-lo mantendo o restante do pedido. Quando ainda há saldo, o operador pode ajustar a quantidade.

A API exige sessão. `GET /api/products` aceita busca e paginação. `POST /api/products` cadastra e `POST /api/products/:id/entries` recebe `quantity` positiva e um UUID em `requestId` por recebimento físico. Reenviar o mesmo produto e quantidade com essa chave devolve o saldo atual. Reutilizar a chave com outro produto ou quantidade gera `409`. Se a resposta se perder, reabra **Repor** para o produto na mesma aba e selecione **Retomar entrada**, inclusive após recarregar a página. `POST /api/sales` recebe um UUID em `requestId` e até 50 linhas distintas em `items`, com `productId` e `quantity`. O recibo pode ser consultado em `GET /api/sales/:id`. Os preços são registrados em centavos pelo servidor.

Cada venda usa uma transação no PostgreSQL. A chave única do pedido serializa reenvios e os produtos são atualizados em ordem de UUID. A baixa exige saldo suficiente na própria instrução de atualização. A linha do pedido registra a saída do produto. Qualquer falha desfaz pedido, linhas e baixas. O estoque insuficiente gera HTTP 409 com o código `INSUFFICIENT_STOCK`, identificação do produto e saldo observado. Após perda da resposta, a aba conserva a chave e consulta o mesmo pedido por reenvio, inclusive após recarga.

Execute `npm run build` e `npm run test:all` para reproduzir os cenários em bancos descartáveis. O teste da última unidade bloqueia o produto até observar duas sessões PostgreSQL aguardando a atualização. Outros testes provocam uma falha de gravação após a baixa, disputam a mesma chave e reproduzem uma venda concorrente enquanto o carrinho está aberto no Chromium.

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

O [Swagger UI](http://localhost:3417/api/docs) permite explorar as operações e executá-las contra a instalação local. O [contrato OpenAPI em JSON](http://localhost:3417/api/openapi.json) é gerado a partir dos controllers e modelos da aplicação.

Para testar uma operação protegida, entre no Acervo no mesmo navegador ou execute `POST /api/auth/login` pelo Swagger. O navegador envia o cookie de sessão automaticamente. Use **Try it out** e **Execute** em `GET /api/products` para consultar o estoque. As operações de escrita atuam no banco da instalação aberta.

Os caminhos abaixo têm prefixo `/api`. A sessão é obrigatória nas rotas operacionais.

| Recurso                    | Operações                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/auth`                    | `GET /session`, `POST /setup`, `POST /login`, `POST /logout`                                                                                 |
| `/customers`, `/equipment` | `GET` e `POST` na coleção. `GET`, `PUT` e `DELETE` em `/:id`.                                                                                |
| `/rentals`                 | Listar, criar, consultar e editar. `DELETE /:id` cancela. `PATCH /:id/pickup` registra a retirada. `PATCH /:id/return` registra a devolução. |
| `/products`, `/sales`      | Consultar e cadastrar produtos, registrar entradas, confirmar vendas e consultar recibos.                                                    |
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

As suítes de integração e navegador criam um banco temporário por grupo usando a conexão configurada em `DATABASE_URL`. O usuário do PostgreSQL de desenvolvimento precisa de permissão para criar bancos. Cada suíte aplica a migração real e remove apenas o banco temporário criado por ela. Os dados de operação ficam no banco original.

- `npm run test:unit` compila o backend e testa regras de vendas e reservas com Jest e persistência simulada, sem precisar iniciar PostgreSQL ou Docker.
- `npm run test:all` executa, em ordem, os testes unitários, os de integração e os de navegador. A integração valida também o contrato OpenAPI e o navegador exercita uma consulta protegida no Swagger.
- `npm test` executa Jest e Supertest para autenticação, CRUD, integridade, concorrência e transições.
- `npm run test:e2e` executa os fluxos de navegador com Playwright em resoluções desktop e móvel.
- `npm run test:demo` executa os dois grupos e atualiza as imagens de demonstração em `docs/demo`.
- `.github/workflows/ci.yml` configura as verificações de formatação, compilação e testes para pushes e pull requests.
