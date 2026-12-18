-- ============================================================
-- P7Mercatto — schema no MESMO projeto do P7Store (pnijzmqygibhwbcnkklm)
-- Reaproveita skus_estoque, entradas_estoque, saidas_estoque,
-- lancamentos_caixa e clientes. Só são criados:
--   pdv_vendas (cabeçalho), p7mercatto_fornecedores, p7mercatto_config.
-- ============================================================

-- 1) Colunas adicionais nas tabelas compartilhadas -----------------
ALTER TABLE public.skus_estoque
  ADD COLUMN IF NOT EXISTS codigo_barras text,
  ADD COLUMN IF NOT EXISTS unidade_venda text DEFAULT 'UN',
  ADD COLUMN IF NOT EXISTS pesavel boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS validade date,
  ADD COLUMN IF NOT EXISTS fornecedor text,
  ADD COLUMN IF NOT EXISTS ativo boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS imagem_url text,
  ADD COLUMN IF NOT EXISTS localizacao text,
  ADD COLUMN IF NOT EXISTS ncm text,
  ADD COLUMN IF NOT EXISTS observacoes text;

ALTER TABLE public.entradas_estoque
  ADD COLUMN IF NOT EXISTS tipo_entrada text DEFAULT 'compra',
  ADD COLUMN IF NOT EXISTS validade date,
  ADD COLUMN IF NOT EXISTS cancelado boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS venda_id uuid;

ALTER TABLE public.saidas_estoque
  ADD COLUMN IF NOT EXISTS venda_id uuid,
  ADD COLUMN IF NOT EXISTS tipo_saida text DEFAULT 'venda',
  ADD COLUMN IF NOT EXISTS cliente_id uuid,
  ADD COLUMN IF NOT EXISTS cliente_nome text,
  ADD COLUMN IF NOT EXISTS forma_pagamento text,
  ADD COLUMN IF NOT EXISTS desconto numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cancelado boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS peso numeric;

ALTER TABLE public.lancamentos_caixa
  ADD COLUMN IF NOT EXISTS venda_id uuid,
  ADD COLUMN IF NOT EXISTS tipo_movimento text,
  ADD COLUMN IF NOT EXISTS forma_pagamento text,
  ADD COLUMN IF NOT EXISTS operador text;

-- 2) Tabelas próprias ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.pdv_vendas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa(id) ON DELETE CASCADE,
  cupom text NOT NULL,
  cliente_id uuid,
  cliente_nome text DEFAULT '',
  subtotal numeric NOT NULL DEFAULT 0,
  desconto numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  custo_total numeric NOT NULL DEFAULT 0,
  forma_pagamento text DEFAULT 'dinheiro',
  pagamentos jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'concluida',
  operador text DEFAULT '',
  cancelada_em timestamptz,
  cancelada_por text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.p7mercatto_fornecedores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa(id) ON DELETE CASCADE,
  nome text NOT NULL,
  cnpj text,
  telefone text,
  email text,
  endereco text,
  cidade text,
  observacoes text,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.p7mercatto_config (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresa(id) ON DELETE CASCADE,
  dados jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS public.p7mercatto_cupom_seq START 1;

CREATE INDEX IF NOT EXISTS idx_pdv_vendas_empresa_data
  ON public.pdv_vendas (empresa_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pdv_vendas_empresa_cupom
  ON public.pdv_vendas (empresa_id, cupom);
CREATE INDEX IF NOT EXISTS idx_saidas_venda
  ON public.saidas_estoque (venda_id);
CREATE INDEX IF NOT EXISTS idx_fornecedores_empresa
  ON public.p7mercatto_fornecedores (empresa_id);

-- 3) RLS: acesso exclusivo via RPCs security definer ----------------
ALTER TABLE public.pdv_vendas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p7mercatto_fornecedores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p7mercatto_config ENABLE ROW LEVEL SECURITY;

-- 4) Empresas permitidas para dono/gerente --------------------------
CREATE OR REPLACE FUNCTION public.p7mercatto_empresas_do_admin()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT id FROM public.empresa
    WHERE lower(coalesce(dono_email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
  UNION
  SELECT f.empresa_id FROM public.funcionarios f
    WHERE lower(coalesce(f.login, '')) = lower(coalesce(auth.jwt()->>'email', ''))
      AND f.is_gerente = true AND f.ativo = true
$$;

CREATE OR REPLACE FUNCTION public.p7mercatto_admin_empresa()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT e FROM public.p7mercatto_empresas_do_admin() e ORDER BY e LIMIT 1
$$;

-- 5) Autorização única para todas as RPCs --------------------------
-- Dono/gerente pela sessão; funcionário pelo header x-empresa-token.
CREATE OR REPLACE FUNCTION public.p7mercatto_empresa_autorizada(p_empresa uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_token text;
  v_func_id uuid;
  v_empresa uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.p7mercatto_empresas_do_admin() e
             WHERE p_empresa IS NULL OR e = p_empresa) THEN
    SELECT e INTO v_empresa FROM public.p7mercatto_empresas_do_admin() e ORDER BY e LIMIT 1;
  ELSE
    BEGIN
      v_token := current_setting('request.headers', true)::json ->> 'x-empresa-token';
    EXCEPTION WHEN OTHERS THEN
      v_token := NULL;
    END;
    IF v_token IS NULL OR v_token = '' THEN
      RAISE EXCEPTION 'SEM_ACESSO';
    END IF;

    SELECT fat.funcionario_id INTO v_func_id
      FROM public.funcionario_app_tokens fat
     WHERE fat.token = v_token AND fat.app_id = 'p7mercatto'
     LIMIT 1;
    IF v_func_id IS NULL THEN
      RAISE EXCEPTION 'SEM_ACESSO';
    END IF;

    SELECT f.empresa_id INTO v_empresa
      FROM public.funcionarios f
     WHERE f.id = v_func_id AND f.ativo = true
     LIMIT 1;
    IF v_empresa IS NULL THEN
      RAISE EXCEPTION 'ACESSO_DESATIVADO';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.funcionarios f
       WHERE f.id = v_func_id
         AND (f.perfil_id IS NULL OR EXISTS (
           SELECT 1 FROM public.perfil_apps pa
            WHERE pa.perfil_id = f.perfil_id AND pa.app_id = 'p7mercatto'
         ))
    ) THEN
      RAISE EXCEPTION 'SEM_PERMISSAO';
    END IF;
  END IF;

  IF p_empresa IS NOT NULL AND p_empresa <> v_empresa THEN
    RAISE EXCEPTION 'SEM_PERMISSAO';
  END IF;
  RETURN v_empresa;
END;
$fn$;

REVOKE ALL ON FUNCTION public.p7mercatto_empresas_do_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.p7mercatto_admin_empresa() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.p7mercatto_empresa_autorizada(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.p7mercatto_empresas_do_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.p7mercatto_admin_empresa() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.p7mercatto_empresa_autorizada(uuid) TO anon, authenticated;
GRANT USAGE ON SEQUENCE public.p7mercatto_cupom_seq TO anon, authenticated;
