-- ============================================================
-- P7Mercatto — Fiado / contas a receber (20/12/2026).
-- Aplicar DEPOIS de 20261219_p7mercatto_fase2.sql.
-- 1) lancamentos_caixa ganha cliente_id (só adiciona coluna; DiGest não usa).
-- 2) Venda fiado: exige cliente e NÃO lança no caixa (antes entrava como se fosse dinheiro).
-- 3) Nova RPC p7mercatto_receber_fiado: registra o pagamento do cliente no caixa.
-- ============================================================

ALTER TABLE public.lancamentos_caixa ADD COLUMN IF NOT EXISTS cliente_id uuid;
CREATE INDEX IF NOT EXISTS idx_lancamentos_cliente ON public.lancamentos_caixa (cliente_id) WHERE cliente_id IS NOT NULL;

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

  -- Fiado precisa de cliente cadastrado desta empresa.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(p_pagamentos, '[]'::jsonb)) x WHERE x->>'forma' = 'fiado') THEN
    IF p_cliente_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.clientes c WHERE c.id = p_cliente_id AND c.empresa_id = v
    ) THEN
      RAISE EXCEPTION 'Venda fiado precisa de um cliente cadastrado';
    END IF;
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
      -- Fiado não é dinheiro no caixa: entra só quando o cliente pagar (p7mercatto_receber_fiado).
      CONTINUE WHEN COALESCE(v_pg->>'forma', '') = 'fiado';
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

CREATE OR REPLACE FUNCTION public.p7mercatto_receber_fiado(
  p_empresa uuid, p_cliente_id uuid, p_valor numeric,
  p_forma text DEFAULT 'dinheiro', p_operador text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_nome text;
  v_forma text := COALESCE(NULLIF(p_forma, ''), 'dinheiro');
  v_id uuid;
BEGIN
  IF COALESCE(p_valor, 0) <= 0 THEN RAISE EXCEPTION 'Informe o valor recebido'; END IF;
  IF v_forma = 'fiado' THEN RAISE EXCEPTION 'Forma de recebimento inválida'; END IF;
  SELECT nome INTO v_nome FROM public.clientes WHERE id = p_cliente_id AND empresa_id = v;
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Cliente não encontrado'; END IF;

  INSERT INTO public.lancamentos_caixa (
    empresa_id, data, categoria, descricao, valor, meio_transacao,
    data_pagamento_recebimento, tipo_movimento, forma_pagamento, operador, cliente_id
  ) VALUES (
    v, now(), 'Recebimento de fiado', 'Fiado — ' || v_nome, p_valor, v_forma,
    now(), 'entrada', v_forma, COALESCE(p_operador, ''), p_cliente_id
  ) RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id::text, 'valor', p_valor);
END;
$fn$;

DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname IN ('p7mercatto_finalizar_venda', 'p7mercatto_receber_fiado')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO anon, authenticated', f.assinatura);
  END LOOP;
END $$;
