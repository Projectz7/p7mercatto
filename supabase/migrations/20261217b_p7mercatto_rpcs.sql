-- ============================================================
-- P7Mercatto — RPCs. Todas usam p7mercatto_empresa_autorizada():
-- dono/gerente por SSO ou funcionário por token da P7Store.
-- Nenhuma escrita direta do cliente: tudo passa por aqui.
-- ============================================================

-- 1) Loader único (leitura) ---------------------------------------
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
      SELECT dados FROM public.p7mercatto_config WHERE empresa_id = v
    ), '{}'::jsonb)
  ) INTO r;
  RETURN r;
END;
$fn$;

-- 2) Produtos ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.p7mercatto_salvar_produto(
  p_empresa uuid, p_dados jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_id uuid := NULLIF(p_dados->>'id', '')::uuid;
  v_linha jsonb;
BEGIN
  IF NULLIF(TRIM(COALESCE(p_dados->>'nome', '')), '') IS NULL THEN
    RAISE EXCEPTION 'Nome do produto é obrigatório';
  END IF;

  IF v_id IS NOT NULL THEN
    UPDATE public.skus_estoque SET
      nome = COALESCE(p_dados->>'nome', nome),
      codigo = NULLIF(p_dados->>'codigo', ''),
      codigo_barras = NULLIF(p_dados->>'codigo_barras', ''),
      descricao = p_dados->>'descricao',
      categoria = NULLIF(p_dados->>'categoria', ''),
      unidade = COALESCE(NULLIF(p_dados->>'unidade', ''), unidade, 'UN'),
      unidade_venda = COALESCE(NULLIF(p_dados->>'unidade_venda', ''), unidade_venda, 'UN'),
      pesavel = COALESCE((p_dados->>'pesavel')::boolean, pesavel, false),
      preco_custo = COALESCE(NULLIF(p_dados->>'preco_custo', '')::numeric, preco_custo, 0),
      preco_venda = COALESCE(NULLIF(p_dados->>'preco_venda', '')::numeric, preco_venda, 0),
      custo_medio = COALESCE(NULLIF(p_dados->>'custo_medio', '')::numeric, custo_medio, 0),
      estoque_minimo = COALESCE(NULLIF(p_dados->>'estoque_minimo', '')::numeric, estoque_minimo, 0),
      quantidade_sistema = COALESCE(NULLIF(p_dados->>'quantidade_sistema', '')::numeric, quantidade_sistema, 0),
      validade = NULLIF(p_dados->>'validade', '')::date,
      fornecedor = NULLIF(p_dados->>'fornecedor', ''),
      ativo = COALESCE((p_dados->>'ativo')::boolean, ativo, true),
      localizacao = NULLIF(p_dados->>'localizacao', ''),
      ncm = NULLIF(p_dados->>'ncm', ''),
      observacoes = p_dados->>'observacoes'
     WHERE id = v_id AND empresa_id = v
     RETURNING to_jsonb(skus_estoque.*) INTO v_linha;
  ELSE
    INSERT INTO public.skus_estoque (
      empresa_id, nome, codigo, codigo_barras, descricao, categoria, unidade, unidade_venda,
      pesavel, preco_custo, preco_venda, custo_medio, estoque_minimo, quantidade_sistema,
      validade, fornecedor, ativo, localizacao, ncm, observacoes
    ) VALUES (
      v, p_dados->>'nome', NULLIF(p_dados->>'codigo', ''), NULLIF(p_dados->>'codigo_barras', ''),
      p_dados->>'descricao', NULLIF(p_dados->>'categoria', ''),
      COALESCE(NULLIF(p_dados->>'unidade', ''), 'UN'),
      COALESCE(NULLIF(p_dados->>'unidade_venda', ''), 'UN'),
      COALESCE((p_dados->>'pesavel')::boolean, false),
      COALESCE(NULLIF(p_dados->>'preco_custo', '')::numeric, 0),
      COALESCE(NULLIF(p_dados->>'preco_venda', '')::numeric, 0),
      COALESCE(NULLIF(p_dados->>'custo_medio', '')::numeric, 0),
      COALESCE(NULLIF(p_dados->>'estoque_minimo', '')::numeric, 0),
      COALESCE(NULLIF(p_dados->>'quantidade_sistema', '')::numeric, 0),
      NULLIF(p_dados->>'validade', '')::date, NULLIF(p_dados->>'fornecedor', ''),
      COALESCE((p_dados->>'ativo')::boolean, true),
      NULLIF(p_dados->>'localizacao', ''), NULLIF(p_dados->>'ncm', ''), p_dados->>'observacoes'
    ) RETURNING to_jsonb(skus_estoque.*) INTO v_linha;
  END IF;

  IF v_linha IS NULL THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;
  RETURN v_linha;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_excluir_produto(p_empresa uuid, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
BEGIN
  UPDATE public.skus_estoque SET ativo = false
   WHERE id = p_id AND empresa_id = v;
  RETURN FOUND;
END;
$fn$;

-- 3) Venda atômica -------------------------------------------------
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
BEGIN
  IF jsonb_array_length(p_carrinho) = 0 THEN
    RAISE EXCEPTION 'Carrinho vazio';
  END IF;

  v_cupom := 'P7M-' || lpad(nextval('public.p7mercatto_cupom_seq')::text, 6, '0');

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

  DELETE FROM public.lancamentos_caixa WHERE venda_id = p_venda_id AND empresa_id = v;
  UPDATE public.pdv_vendas
     SET status = 'cancelada', cancelada_em = now(),
         cancelada_por = COALESCE(auth.jwt()->>'email', 'sistema')
   WHERE id = p_venda_id AND empresa_id = v;

  RETURN jsonb_build_object('cupom', v_cupom, 'status', 'cancelada');
END;
$fn$;

-- 4) Entrada e saída de mercadoria --------------------------------
CREATE OR REPLACE FUNCTION public.p7mercatto_entrada(
  p_empresa uuid, p_itens jsonb, p_fornecedor text DEFAULT '', p_nota text DEFAULT '',
  p_data date DEFAULT NULL, p_observacao text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_item jsonb;
  v_sku uuid;
  v_qtd numeric;
  v_custo numeric;
  v_atual numeric;
  v_media numeric;
  v_validade date;
  v_count int := 0;
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_sku := NULLIF(v_item->>'id', '')::uuid;
    v_qtd := COALESCE(NULLIF(v_item->>'quantidade', '')::numeric, 0);
    v_custo := COALESCE(NULLIF(v_item->>'custo_unitario', '')::numeric, 0);
    v_validade := NULLIF(v_item->>'validade', '')::date;
    IF v_sku IS NULL OR v_qtd <= 0 THEN RAISE EXCEPTION 'Item de entrada inválido'; END IF;

    SELECT COALESCE(quantidade_sistema, 0), COALESCE(custo_medio, preco_custo, 0)
      INTO v_atual, v_media FROM public.skus_estoque WHERE id = v_sku AND empresa_id = v;
    IF v_atual IS NULL THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;

    INSERT INTO public.entradas_estoque (
      empresa_id, sku_id, quantidade, custo_unitario, custo_total, preco_unitario,
      fornecedor, nota_fiscal, data_entrada, observacao, tipo_entrada, validade
    ) VALUES (
      v, v_sku, v_qtd, v_custo, v_qtd * v_custo,
      COALESCE(NULLIF(v_item->>'preco_unitario', '')::numeric, 0),
      NULLIF(p_fornecedor, ''), NULLIF(p_nota, ''),
      COALESCE(p_data, CURRENT_DATE), p_observacao, 'compra', v_validade
    );

    IF v_atual + v_qtd > 0 THEN
      v_media := (v_media * v_atual + v_custo * v_qtd) / (v_atual + v_qtd);
    ELSE
      v_media := v_custo;
    END IF;

    UPDATE public.skus_estoque
       SET quantidade_sistema = v_atual + v_qtd,
           custo_medio = v_media,
           preco_custo = COALESCE(NULLIF(v_item->>'custo_unitario', '')::numeric, preco_custo, 0),
           validade = COALESCE(v_validade, validade)
     WHERE id = v_sku AND empresa_id = v;
    v_count := v_count + 1;
  END LOOP;
  RETURN jsonb_build_object('itens', v_count, 'tipo', 'entrada');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_saida(
  p_empresa uuid, p_itens jsonb, p_destino text DEFAULT '', p_tipo text DEFAULT 'perda',
  p_data date DEFAULT NULL, p_observacao text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_item jsonb;
  v_sku uuid;
  v_qtd numeric;
  v_nome text;
  v_estoque numeric;
  v_custo numeric;
  v_count int := 0;
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_sku := NULLIF(v_item->>'id', '')::uuid;
    v_qtd := COALESCE(NULLIF(v_item->>'quantidade', '')::numeric, 0);
    IF v_sku IS NULL OR v_qtd <= 0 THEN RAISE EXCEPTION 'Item de saída inválido'; END IF;

    SELECT nome, COALESCE(quantidade_sistema, 0), COALESCE(custo_medio, preco_custo, 0)
      INTO v_nome, v_estoque, v_custo
      FROM public.skus_estoque WHERE id = v_sku AND empresa_id = v FOR UPDATE;
    IF v_nome IS NULL THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;
    IF v_estoque < v_qtd THEN RAISE EXCEPTION 'Estoque insuficiente para %', v_nome; END IF;

    INSERT INTO public.saidas_estoque (
      empresa_id, sku_id, quantidade, custo_unitario, custo_total, preco_unitario,
      destino, data_saida, observacao, tipo_saida, usuario
    ) VALUES (
      v, v_sku, v_qtd, v_custo, v_qtd * v_custo, 0,
      NULLIF(p_destino, ''), COALESCE(p_data, CURRENT_DATE),
      p_observacao, COALESCE(NULLIF(p_tipo, ''), 'perda'), ''
    );

    UPDATE public.skus_estoque
       SET quantidade_sistema = v_estoque - v_qtd,
           valor_total = (v_estoque - v_qtd) * v_custo
     WHERE id = v_sku AND empresa_id = v;
    v_count := v_count + 1;
  END LOOP;
  RETURN jsonb_build_object('itens', v_count, 'tipo', 'saida');
END;
$fn$;

-- 5) Caixa ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.p7mercatto_caixa_movimento(
  p_empresa uuid, p_tipo text, p_valor numeric, p_forma text DEFAULT 'dinheiro',
  p_descricao text DEFAULT '', p_operador text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_id uuid;
BEGIN
  IF COALESCE(p_valor, 0) = 0 THEN RAISE EXCEPTION 'Informe um valor'; END IF;
  INSERT INTO public.lancamentos_caixa (
    empresa_id, data, categoria, descricao, valor, meio_transacao,
    data_pagamento_recebimento, tipo_movimento, forma_pagamento, operador
  ) VALUES (
    v, now(), COALESCE(NULLIF(p_tipo, ''), 'Outro'), p_descricao, p_valor,
    COALESCE(NULLIF(p_forma, ''), 'dinheiro'), now(),
    CASE WHEN p_valor >= 0 THEN 'entrada' ELSE 'saida' END,
    COALESCE(NULLIF(p_forma, ''), 'dinheiro'), COALESCE(p_operador, '')
  ) RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id::text);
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
BEGIN
  SELECT COALESCE(sum(valor), 0) INTO v_total
    FROM public.lancamentos_caixa
   WHERE empresa_id = v AND created_at >= CURRENT_DATE;
  INSERT INTO public.lancamentos_caixa (
    empresa_id, data, categoria, descricao, valor, meio_transacao,
    tipo_movimento, forma_pagamento, operador, observacao
  ) VALUES (v, now(), 'Fechamento', 'Fechamento do dia', 0, 'caixa',
            'fechamento', 'caixa', COALESCE(p_operador, ''), p_observacao);
  RETURN jsonb_build_object('total', v_total, 'fechado_em', now());
END;
$fn$;

-- 6) Cadastros e configuração -------------------------------------
CREATE OR REPLACE FUNCTION public.p7mercatto_salvar_cliente(p_empresa uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_id uuid := NULLIF(p_dados->>'id', '')::uuid;
  v_linha jsonb;
BEGIN
  IF v_id IS NOT NULL THEN
    UPDATE public.clientes SET
      nome = COALESCE(NULLIF(p_dados->>'nome', ''), nome),
      telefone = NULLIF(p_dados->>'telefone', ''),
      email = NULLIF(p_dados->>'email', ''),
      cnpj = NULLIF(p_dados->>'cnpj', ''),
      endereco = NULLIF(p_dados->>'endereco', ''),
      cidade = NULLIF(p_dados->>'cidade', ''),
      estado = NULLIF(p_dados->>'estado', ''),
      cep = NULLIF(p_dados->>'cep', ''),
      observacoes = p_dados->>'observacoes'
     WHERE id = v_id AND empresa_id = v
     RETURNING to_jsonb(clientes.*) INTO v_linha;
  ELSE
    INSERT INTO public.clientes (empresa_id, nome, telefone, email, cnpj, endereco, cidade, estado, cep, observacoes)
    VALUES (v, COALESCE(NULLIF(p_dados->>'nome', ''), 'Consumidor'), NULLIF(p_dados->>'telefone', ''),
            NULLIF(p_dados->>'email', ''), NULLIF(p_dados->>'cnpj', ''), NULLIF(p_dados->>'endereco', ''),
            NULLIF(p_dados->>'cidade', ''), NULLIF(p_dados->>'estado', ''), NULLIF(p_dados->>'cep', ''),
            p_dados->>'observacoes')
    RETURNING to_jsonb(clientes.*) INTO v_linha;
  END IF;
  RETURN v_linha;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_salvar_fornecedor(p_empresa uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_id uuid := NULLIF(p_dados->>'id', '')::uuid;
  v_linha jsonb;
BEGIN
  IF v_id IS NOT NULL THEN
    UPDATE public.p7mercatto_fornecedores SET
      nome = COALESCE(NULLIF(p_dados->>'nome', ''), nome),
      cnpj = NULLIF(p_dados->>'cnpj', ''), telefone = NULLIF(p_dados->>'telefone', ''),
      email = NULLIF(p_dados->>'email', ''), endereco = NULLIF(p_dados->>'endereco', ''),
      cidade = NULLIF(p_dados->>'cidade', ''), observacoes = p_dados->>'observacoes',
      ativo = COALESCE((p_dados->>'ativo')::boolean, ativo, true)
     WHERE id = v_id AND empresa_id = v
     RETURNING to_jsonb(p7mercatto_fornecedores.*) INTO v_linha;
  ELSE
    INSERT INTO public.p7mercatto_fornecedores
      (empresa_id, nome, cnpj, telefone, email, endereco, cidade, observacoes)
    VALUES (v, COALESCE(NULLIF(p_dados->>'nome', ''), 'Fornecedor'), NULLIF(p_dados->>'cnpj', ''),
            NULLIF(p_dados->>'telefone', ''), NULLIF(p_dados->>'email', ''),
            NULLIF(p_dados->>'endereco', ''), NULLIF(p_dados->>'cidade', ''), p_dados->>'observacoes')
    RETURNING to_jsonb(p7mercatto_fornecedores.*) INTO v_linha;
  END IF;
  RETURN v_linha;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_excluir_fornecedor(p_empresa uuid, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
BEGIN
  UPDATE public.p7mercatto_fornecedores SET ativo = false WHERE id = p_id AND empresa_id = v;
  RETURN FOUND;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_config_salvar(p_empresa uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
BEGIN
  INSERT INTO public.p7mercatto_config (empresa_id, dados, updated_at)
  VALUES (v, p_dados, now())
  ON CONFLICT (empresa_id) DO UPDATE SET dados = EXCLUDED.dados, updated_at = now();
  RETURN p_dados;
END;
$fn$;

-- 7) Permissões ----------------------------------------------------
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
