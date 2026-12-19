# P7Mercatto

App de PDV, estoque e caixa para pequenos mercados e distribuidoras de alimentos, bebidas, gás e frutas — integrado ao ecossistema P7Store.

**Produção:** https://p7mercatto.vercel.app · **Repositório:** https://github.com/Projectz7/p7mercatto

## Regras de arquitetura

- **Sem login próprio.** Dono/gerente entram por SSO (hash `access_token` enviado pela P7Store); funcionários entram pelo link `/access/:token` validado pela RPC `validar_app_token` com `p_app_id = 'p7mercatto'`.
- **Um único banco.** Todas as tabelas ficam no projeto Supabase do P7Store (`pnijzmqygibhwbcnkklm`). Reaproveitamos `skus_estoque`, `entradas_estoque`, `saidas_estoque`, `lancamentos_caixa` e `clientes`; só criamos `pdv_vendas`, `p7mercatto_fornecedores` e `p7mercatto_config`.
- **Escrita somente via RPC** `p7mercatto_*` (security definer) — o cliente nunca escreve direto nas tabelas.
- Áreas que dependem de outro app do ecossistema mostram o card "Integração com outro App — Em desenvolvimento" e não derrubam a página.

## Configuração

```bash
npm install
cp .env.example .env   # preencher com as credenciais do projeto P7Store
npm run dev
```

Variáveis: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Migrations

Aplicar em ordem no projeto Supabase do P7Store:

1. `supabase/migrations/20261217_p7mercatto_schema.sql`
2. `supabase/migrations/20261217b_p7mercatto_rpcs.sql`
3. `supabase/migrations/20261217d_p7mercatto_inventario.sql`
4. `supabase/migrations/20261219_p7mercatto_fase2.sql` (papel de gerente, cupom por empresa, estorno, fechamento no dia de Brasília)

**Não aplicar** `20261217c_p7mercatto_acesso.sql`: a liberação de apps para empresas e perfis é feita somente pela conta ADM da P7Store.

## Módulos

Painel, PDV, Produtos, Estoque, Entradas, Saídas, Clientes, Fornecedores, Caixa, Relatórios e Configurações.

> **Cupom fiscal:** o navegador emite comprovante/cupom não fiscal (ESC/POS, WebUSB/Bluetooth e PDF). Para cupom fiscal homologado (SEFAZ/PAF), use o adaptador configurado em Configurações → Integração fiscal.
