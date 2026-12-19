-- ============================================================
-- P7Mercatto — Fase 2 (19/12/2026). Aplicar DEPOIS de 20261217 (schema),
-- 20261217b (rpcs) e 20261217d (inventário).
-- NÃO aplicar 20261217c_p7mercatto_acesso.sql: a liberação do app para
-- empresas e perfis é feita só pela conta ADM da P7Store.
--
-- 1) Dono com mais de uma empresa: usa a empresa pedida, não a primeira.
-- 2) Papel de gerente: cancelar venda, configurar, inventário e fechar caixa.
-- 3) Chave do serviço fiscal não vai para operador comum.
-- 4) Cupom numerado por empresa.
-- 5) Cancelar venda lança estorno no caixa em vez de apagar.
-- 6) Fechamento do caixa pelo dia de Brasília e só com movimentos do PDV.
-- ============================================================

-- 1) Autorização: respeita a empresa pedida pelo dono/gerente ----------
CREATE OR REPLACE FUNCTION public.p7mercatto_empresa_autorizada(p_empresa uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_token text;
  v_func_id uuid;
  v_empresa uuid;
BEGIN
  IF p_empresa IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.p7mercatto_empresas_do_admin() e WHERE e = p_empresa) THEN
    v_empresa := p_empresa;
  ELSIF p_empresa IS NULL AND EXISTS (SELECT 1 FROM public.p7mercatto_empresas_do_admin()) THEN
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

-- 2) Quem é gerente: dono/gerente logado pela P7Store, ou funcionário
--    com is_gerente = true entrando pelo token do app.
CREATE OR REPLACE FUNCTION public.p7mercatto_eh_gerente()
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_token text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.p7mercatto_empresas_do_admin()) THEN
    RETURN true;
  END IF;
  BEGIN
    v_token := current_setting('request.headers', true)::json ->> 'x-empresa-token';
  EXCEPTION WHEN OTHERS THEN
    v_token := NULL;
  END;
  IF v_token IS NULL OR v_token = '' THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM public.funcionario_app_tokens fat
      JOIN public.funcionarios f ON f.id = fat.funcionario_id
     WHERE fat.token = v_token AND fat.app_id = 'p7mercatto'
       AND f.ativo = true AND f.is_gerente = true
  );
END;
$fn$;

-- 4) Contador de cupom por empresa (começa do maior número já usado) ----
CREATE TABLE IF NOT EXISTS public.p7mercatto_cupom_contador (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresa(id) ON DELETE CASCADE,
  ultimo bigint NOT NULL DEFAULT 0
);
ALTER TABLE public.p7mercatto_cupom_contador ENABLE ROW LEVEL SECURITY;

INSERT INTO public.p7mercatto_cupom_contador (empresa_id, ultimo)
SELECT empresa_id, MAX(NULLIF(substring(cupom from '([0-9]+)$'), '')::bigint)
  FROM public.pdv_vendas
 GROUP BY empresa_id
ON CONFLICT (empresa_id) DO NOTHING;

-- Funções atualizadas ------------------------------------------------
CREATE OR REPLACE FUNCTION public.p7mercatto_carregar(p_empresa uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  r jsonb;
BEGIN
  SELECT jsonb_build_object(
    'empresa', (SELECT to_jsonb(e) FROM public.empresa e WHERE e.id = v),
    'produtos', COALESCE((
      SELECT jsonb_agg(to_jsonb(s) ORDER BY s.nome)
        FROM public.skus_estoque s
       WHERE s.empresa_id = v AND COALESCE(s.ativo, true) = true
    ), '[]'::jsonb),
    'entradas', COALESCE((
      SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC)
        FROM public.entradas_estoque e
       WHERE e.empresa_id = v AND COALESCE(e.cancelado, false) = false
    ), '[]'::jsonb),
    'saidas', COALESCE((
      SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at DESC)
        FROM public.saidas_estoque s
       WHERE s.empresa_id = v AND COALESCE(s.cancelado, false) = false
    ), '[]'::jsonb),
    'vendas', COALESCE((
      SELECT jsonb_agg(to_jsonb(vd) ORDER BY vd.created_at DESC)
        FROM public.pdv_vendas vd WHERE vd.empresa_id = v
    ), '[]'::jsonb),
    'lancamentos', COALESCE((
      SELECT jsonb_agg(to_jsonb(l) ORDER BY l.created_at DESC)
        FROM public.lancamentos_caixa l WHERE l.empresa_id = v
    ), '[]'::jsonb),
    'clientes', COALESCE((
      SELECT jsonb_agg(to_jsonb(c) ORDER BY c.nome)
        FROM public.clientes c WHERE c.empresa_id = v
    ), '[]'::jsonb),
    'fornecedores', COALESCE((
      SELECT jsonb_agg(to_jsonb(f) ORDER BY f.nome)
        FROM public.p7mercatto_fornecedores f
       WHERE f.empresa_id = v AND f.ativo = true
    ), '[]'::jsonb),
    'config', COALESCE((
      SELECT CASE WHEN public.p7mercatto_eh_gerente() THEN dados ELSE dados - 'fiscal_chave' END
        FROM public.p7mercatto_config WHERE empresa_id = v
    ), '{}'::jsonb)
  ) INTO r;
  RETURN r;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_finalizar_venda(
  p_empresa uuid,
  p_carrinho jsonb,
  p_pagamentos jsonb DEFAULT '[]'::jsonb,
  p_cliente_id uuid DEFAULT NULL,
  p_cliente_nome text DEFAULT '',
  p_desconto numeric DEFAULT 0,
  p_operador text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_venda uuid;
  v_cupom text;
  v_item jsonb;
  v_sku uuid;
  v_qtd numeric;
  v_preco numeric;
  v_custo numeric;
  v_nome text;
  v_estoque numeric;
  v_subtotal numeric := 0;
  v_custo_total numeric := 0;
  v_total numeric := 0;
  v_pg jsonb;
  v_forma text := 'dinheiro';
  v_count int := 0;
  v_num bigint;
BEGIN
  IF jsonb_array_length(p_carrinho) = 0 THEN
    RAISE EXCEPTION 'Carrinho vazio';
  END IF;

  -- Numeração própria de cada empresa (antes era uma sequência única para todas).
  INSERT INTO public.p7mercatto_cupom_contador (empresa_id, ultimo) VALUES (v, 1)
  ON CONFLICT (empresa_id) DO UPDATE SET ultimo = public.p7mercatto_cupom_contador.ultimo + 1
  RETURNING ultimo INTO v_num;
  v_cupom := 'P7M-' || lpad(v_num::text, 6, '0');

  INSERT INTO public.pdv_vendas (empresa_id, cupom, cliente_id, cliente_nome, operador)
  VALUES (v, v_cupom, p_cliente_id, COALESCE(p_cliente_nome, ''), COALESCE(p_operador, ''))
  RETURNING id INTO v_venda;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_carrinho) LOOP
    v_sku := NULLIF(v_item->>'id', '')::uuid;
    v_qtd := COALESCE(NULLIF(v_item->>'quantidade', '')::numeric, 0);
    IF v_sku IS NULL OR v_qtd <= 0 THEN
      RAISE EXCEPTION 'Item inválido no carrinho';
    END IF;

    SELECT s.nome, s.preco_venda, COALESCE(s.custo_medio, s.preco_custo, 0),
           COALESCE(s.quantidade_sistema, 0)
      INTO v_nome, v_preco, v_custo, v_estoque
      FROM public.skus_estoque s
     WHERE s.id = v_sku AND s.empresa_id = v
     FOR UPDATE;

    IF v_nome IS NULL THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;
    IF v_estoque < v_qtd THEN
      RAISE EXCEPTION 'Estoque insuficiente para % (disponível: %)', v_nome, v_estoque;
    END IF;

    v_preco := COALESCE(NULLIF(v_item->>'preco_unitario', '')::numeric, v_preco, 0);
    v_subtotal := v_subtotal + v_qtd * v_preco;
    v_custo_total := v_custo_total + v_qtd * v_custo;

    INSERT INTO public.saidas_estoque (
      empresa_id, sku_id, quantidade, preco_unitario, custo_unitario, custo_total,
      destino, data_saida, observacao, venda_id, tipo_saida, forma_pagamento,
      cliente_nome, desconto, peso, usuario
    ) VALUES (
      v, v_sku, v_qtd, v_preco, v_custo, v_qtd * v_custo,
      'Venda ' || v_cupom, CURRENT_DATE, 'PDV ' || v_cupom, v_venda, 'venda',
      COALESCE(NULLIF(v_item->>'forma_pagamento', ''), 'dinheiro'),
      COALESCE(p_cliente_nome, ''), 0, NULLIF(v_item->>'peso', '')::numeric,
      COALESCE(p_operador, '')
    );

    UPDATE public.skus_estoque
       SET quantidade_sistema = COALESCE(quantidade_sistema, 0) - v_qtd,
           valor_total = (COALESCE(quantidade_sistema, 0) - v_qtd) * COALESCE(custo_medio, preco_custo, 0)
     WHERE id = v_sku AND empresa_id = v;
    v_count := v_count + 1;
  END LOOP;

  v_total := GREATEST(v_subtotal - COALESCE(p_desconto, 0), 0);

  IF jsonb_array_length(p_pagamentos) > 0 THEN
    SELECT COALESCE(p_pagamentos->0->>'forma', 'dinheiro') INTO v_forma;
    FOR v_pg IN SELECT * FROM jsonb_array_elements(p_pagamentos) LOOP
      INSERT INTO public.lancamentos_caixa (
        empresa_id, data, categoria, descricao, valor, meio_transacao,
        data_pagamento_recebimento, venda_id, tipo_movimento, forma_pagamento, operador
      ) VALUES (
        v, now(), 'Venda', 'Cupom ' || v_cupom,
        COALESCE(NULLIF(v_pg->>'valor', '')::numeric, 0),
        COALESCE(NULLIF(v_pg->>'forma', ''), 'dinheiro'), now(), v_venda,
        'entrada', COALESCE(NULLIF(v_pg->>'forma', ''), 'dinheiro'), COALESCE(p_operador, '')
      );
    END LOOP;
  ELSE
    INSERT INTO public.lancamentos_caixa (
      empresa_id, data, categoria, descricao, valor, meio_transacao,
      data_pagamento_recebimento, venda_id, tipo_movimento, forma_pagamento, operador
    ) VALUES (v, now(), 'Venda', 'Cupom ' || v_cupom, v_total, v_forma, now(),
              v_venda, 'entrada', v_forma, COALESCE(p_operador, ''));
  END IF;

  UPDATE public.pdv_vendas
     SET subtotal = v_subtotal, desconto = COALESCE(p_desconto, 0), total = v_total,
         custo_total = v_custo_total, forma_pagamento = v_forma, pagamentos = p_pagamentos
   WHERE id = v_venda AND empresa_id = v;

  RETURN jsonb_build_object(
    'id', v_venda::text, 'cupom', v_cupom, 'subtotal', v_subtotal,
    'desconto', COALESCE(p_desconto, 0), 'total', v_total, 'itens', v_count
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_cancelar_venda(p_empresa uuid, p_venda_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_status text;
  v_cupom text;
  v_saida record;
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  SELECT status, cupom INTO v_status, v_cupom
    FROM public.pdv_vendas WHERE id = p_venda_id AND empresa_id = v;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Venda não encontrada'; END IF;
  IF v_status = 'cancelada' THEN RAISE EXCEPTION 'Venda já cancelada'; END IF;

  FOR v_saida IN
    SELECT * FROM public.saidas_estoque
     WHERE venda_id = p_venda_id AND empresa_id = v AND COALESCE(cancelado, false) = false
  LOOP
    UPDATE public.skus_estoque
       SET quantidade_sistema = COALESCE(quantidade_sistema, 0) + v_saida.quantidade
     WHERE id = v_saida.sku_id AND empresa_id = v;
    UPDATE public.saidas_estoque SET cancelado = true WHERE id = v_saida.id;
  END LOOP;

  -- Estorno em vez de apagar: o caixa (e o DiGest) mantém o histórico e o saldo zera a venda.
  INSERT INTO public.lancamentos_caixa (
    empresa_id, data, categoria, descricao, valor, meio_transacao,
    data_pagamento_recebimento, venda_id, tipo_movimento, forma_pagamento, operador
  )
  SELECT l.empresa_id, now(), 'Estorno de venda', 'Estorno cupom ' || v_cupom, -l.valor,
         l.meio_transacao, now(), l.venda_id, 'saida', l.forma_pagamento,
         COALESCE(auth.jwt()->>'email', '')
    FROM public.lancamentos_caixa l
   WHERE l.venda_id = p_venda_id AND l.empresa_id = v
     AND l.tipo_movimento = 'entrada' AND l.valor > 0;
  UPDATE public.pdv_vendas
     SET status = 'cancelada', cancelada_em = now(),
         cancelada_por = COALESCE(auth.jwt()->>'email', 'sistema')
   WHERE id = p_venda_id AND empresa_id = v;

  RETURN jsonb_build_object('cupom', v_cupom, 'status', 'cancelada');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_fechar_caixa(
  p_empresa uuid, p_operador text DEFAULT '', p_observacao text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_total numeric;
  v_inicio timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  SELECT COALESCE(sum(valor), 0) INTO v_total
    FROM public.lancamentos_caixa
   WHERE empresa_id = v AND created_at >= v_inicio
     AND tipo_movimento IN ('entrada', 'saida');
  INSERT INTO public.lancamentos_caixa (
    empresa_id, data, categoria, descricao, valor, meio_transacao,
    tipo_movimento, forma_pagamento, operador, observacao
  ) VALUES (v, now(), 'Fechamento', 'Fechamento do dia', 0, 'caixa',
            'fechamento', 'caixa', COALESCE(p_operador, ''), p_observacao);
  RETURN jsonb_build_object('total', v_total, 'fechado_em', now());
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_config_salvar(p_empresa uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  INSERT INTO public.p7mercatto_config (empresa_id, dados, updated_at)
  VALUES (v, p_dados, now())
  ON CONFLICT (empresa_id) DO UPDATE SET dados = EXCLUDED.dados, updated_at = now();
  RETURN p_dados;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_inventario(
  p_empresa uuid, p_itens jsonb, p_observacao text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_item jsonb;
  v_sku uuid;
  v_fisico numeric;
  v_sistema numeric;
  v_custo numeric;
  v_diff numeric;
  v_nome text;
  v_count int := 0;
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_sku := NULLIF(v_item->>'id', '')::uuid;
    v_fisico := COALESCE(NULLIF(v_item->>'quantidade', '')::numeric, -1);
    IF v_sku IS NULL OR v_fisico < 0 THEN RAISE EXCEPTION 'Item de inventário inválido'; END IF;

    SELECT nome, COALESCE(quantidade_sistema, 0), COALESCE(custo_medio, preco_custo, 0)
      INTO v_nome, v_sistema, v_custo
      FROM public.skus_estoque WHERE id = v_sku AND empresa_id = v FOR UPDATE;
    IF v_nome IS NULL THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;

    v_diff := v_fisico - v_sistema;

    UPDATE public.skus_estoque
       SET quantidade_fisica = v_fisico,
           divergencia = v_diff,
           quantidade_sistema = v_fisico,
           valor_total = v_fisico * v_custo,
           alerta = CASE WHEN v_diff <> 0 THEN 'Ajustado por inventário' ELSE alerta END
     WHERE id = v_sku AND empresa_id = v;

    IF v_diff > 0 THEN
      INSERT INTO public.entradas_estoque (
        empresa_id, sku_id, quantidade, custo_unitario, custo_total,
        fornecedor, nota_fiscal, data_entrada, observacao, tipo_entrada
      ) VALUES (v, v_sku, v_diff, 0, 0, '', '', CURRENT_DATE,
                COALESCE(p_observacao, '') || ' (inventário)', 'ajuste');
    ELSIF v_diff < 0 THEN
      INSERT INTO public.saidas_estoque (
        empresa_id, sku_id, quantidade, custo_unitario, custo_total,
        destino, data_saida, observacao, tipo_saida
      ) VALUES (v, v_sku, -v_diff, v_custo, (-v_diff) * v_custo, 'Inventário',
                CURRENT_DATE, COALESCE(p_observacao, ''), 'ajuste');
    END IF;
    v_count := v_count + 1;
  END LOOP;
  RETURN jsonb_build_object('itens', v_count, 'tipo', 'inventario');
END;
$fn$;

-- Permissões (mesmo padrão das outras migrations do app) -------------
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname LIKE 'p7mercatto_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO anon, authenticated', f.assinatura);
  END LOOP;
END $$;
