-- ============================================================
-- P7Mercatto — Importar nota fiscal de compra (21/12/2026).
-- Aplicar DEPOIS de 20261219_p7mercatto_fase2.sql (usa p7mercatto_eh_gerente).
-- 1) p7mercatto_notas_entrada: notas já importadas (impede entrar duas vezes no estoque).
-- 2) p7mercatto_produto_fornecedor: lembra "código do fornecedor → produto" e a
--    quantidade por embalagem, para a próxima nota do mesmo fornecedor já vir ligada.
-- 3) RPC p7mercatto_nota_vinculos: consulta antes da conferência.
-- 4) RPC p7mercatto_importar_nota: cria produtos novos, dá a entrada (custo médio),
--    atualiza preço de venda marcado e grava a nota — tudo numa transação.
-- Só adiciona tabelas/funções. Não altera nenhuma tabela ou função existente.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.p7mercatto_notas_entrada (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa(id) ON DELETE CASCADE,
  identificador text,
  chave text,
  numero text,
  serie text,
  emissao date,
  fornecedor_nome text,
  fornecedor_cnpj text,
  valor_total numeric DEFAULT 0,
  origem text,
  itens integer DEFAULT 0,
  operador text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_p7mercatto_notas_ident
  ON public.p7mercatto_notas_entrada (empresa_id, identificador) WHERE identificador IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.p7mercatto_produto_fornecedor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa(id) ON DELETE CASCADE,
  fornecedor_cnpj text NOT NULL,
  codigo_fornecedor text NOT NULL,
  sku_id uuid NOT NULL REFERENCES public.skus_estoque(id) ON DELETE CASCADE,
  fator numeric NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, fornecedor_cnpj, codigo_fornecedor)
);

-- Acesso só pelas RPCs (security definer), como as outras tabelas do Mercatto.
ALTER TABLE public.p7mercatto_notas_entrada ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p7mercatto_produto_fornecedor ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.p7mercatto_nota_vinculos(
  p_empresa uuid, p_cnpj text DEFAULT '', p_identificador text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_cnpj text := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');
  v_ja jsonb;
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;

  SELECT jsonb_build_object('em', created_at, 'operador', operador)
    INTO v_ja
    FROM public.p7mercatto_notas_entrada
   WHERE empresa_id = v AND identificador = NULLIF(TRIM(p_identificador), '')
   LIMIT 1;

  RETURN jsonb_build_object(
    'ja_importada', v_ja,
    'vinculos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('codigo_fornecedor', codigo_fornecedor, 'sku_id', sku_id, 'fator', fator))
        FROM public.p7mercatto_produto_fornecedor
       WHERE empresa_id = v AND v_cnpj <> '' AND fornecedor_cnpj = v_cnpj
    ), '[]'::jsonb)
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_importar_nota(
  p_empresa uuid, p_nota jsonb, p_itens jsonb, p_operador text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_ident text := NULLIF(TRIM(COALESCE(p_nota->>'identificador', '')), '');
  v_cnpj text := regexp_replace(COALESCE(p_nota->>'fornecedor_cnpj', ''), '\D', '', 'g');
  v_forn text := NULLIF(TRIM(COALESCE(p_nota->>'fornecedor_nome', '')), '');
  v_numero text := NULLIF(TRIM(COALESCE(p_nota->>'numero', '')), '');
  v_item jsonb;
  v_sku uuid;
  v_linha jsonb;
  v_novo jsonb;
  v_qtd numeric;
  v_custo numeric;
  v_preco numeric;
  v_ean text;
  v_entradas jsonb := '[]'::jsonb;
  v_precos jsonb := '[]'::jsonb;
  v_novos int := 0;
  v_nota uuid;
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  IF jsonb_typeof(p_itens) <> 'array' OR jsonb_array_length(p_itens) = 0 THEN
    RAISE EXCEPTION 'Nenhum item para dar entrada';
  END IF;
  IF v_ident IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.p7mercatto_notas_entrada WHERE empresa_id = v AND identificador = v_ident
  ) THEN
    RAISE EXCEPTION 'Esta nota já foi importada antes';
  END IF;

  -- Fornecedor: cadastra se ainda não existe (pelo CNPJ).
  IF v_cnpj <> '' AND v_forn IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.p7mercatto_fornecedores
     WHERE empresa_id = v AND regexp_replace(COALESCE(cnpj, ''), '\D', '', 'g') = v_cnpj
  ) THEN
    INSERT INTO public.p7mercatto_fornecedores (empresa_id, nome, cnpj) VALUES (v, v_forn, v_cnpj);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_sku := NULLIF(v_item->>'sku_id', '')::uuid;
    v_qtd := COALESCE(NULLIF(v_item->>'quantidade', '')::numeric, 0);
    v_custo := COALESCE(NULLIF(v_item->>'custo_unitario', '')::numeric, 0);
    v_preco := NULLIF(v_item->>'preco_venda', '')::numeric;
    v_ean := NULLIF(regexp_replace(COALESCE(v_item->>'codigo_barras', ''), '\D', '', 'g'), '');
    IF v_qtd <= 0 THEN RAISE EXCEPTION 'Quantidade inválida no item %', COALESCE(v_item->>'nome', ''); END IF;

    IF v_sku IS NULL THEN
      v_novo := jsonb_build_object(
        'nome', v_item->>'nome',
        'codigo_barras', COALESCE(v_ean, ''),
        'categoria', COALESCE(v_item->>'categoria', ''),
        'unidade', COALESCE(NULLIF(v_item->>'unidade', ''), 'UN'),
        'unidade_venda', COALESCE(NULLIF(v_item->>'unidade', ''), 'UN'),
        'pesavel', COALESCE(v_item->>'unidade', '') IN ('KG', 'G'),
        'ncm', COALESCE(v_item->>'ncm', ''),
        'preco_custo', v_custo,
        'custo_medio', v_custo,
        'preco_venda', COALESCE(v_preco, 0),
        'fornecedor', COALESCE(v_forn, '')
      );
      v_linha := public.p7mercatto_salvar_produto(v, v_novo);
      v_sku := (v_linha->>'id')::uuid;
      v_novos := v_novos + 1;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM public.skus_estoque WHERE id = v_sku AND empresa_id = v) THEN
        RAISE EXCEPTION 'Produto não encontrado';
      END IF;
      -- Preenche código de barras e NCM só quando o produto ainda não tem.
      UPDATE public.skus_estoque
         SET codigo_barras = COALESCE(NULLIF(codigo_barras, ''), v_ean),
             ncm = COALESCE(NULLIF(ncm, ''), NULLIF(v_item->>'ncm', ''))
       WHERE id = v_sku AND empresa_id = v;
      IF v_preco IS NOT NULL AND v_preco > 0 THEN
        v_precos := v_precos || jsonb_build_object('id', v_sku, 'preco', v_preco);
      END IF;
    END IF;

    v_entradas := v_entradas || jsonb_build_object(
      'id', v_sku, 'quantidade', v_qtd, 'custo_unitario', v_custo,
      'validade', COALESCE(v_item->>'validade', '')
    );

    IF v_cnpj <> '' AND NULLIF(TRIM(COALESCE(v_item->>'codigo_fornecedor', '')), '') IS NOT NULL THEN
      INSERT INTO public.p7mercatto_produto_fornecedor (empresa_id, fornecedor_cnpj, codigo_fornecedor, sku_id, fator, updated_at)
      VALUES (v, v_cnpj, TRIM(v_item->>'codigo_fornecedor'), v_sku,
              GREATEST(COALESCE(NULLIF(v_item->>'fator', '')::numeric, 1), 0.001), now())
      ON CONFLICT (empresa_id, fornecedor_cnpj, codigo_fornecedor)
      DO UPDATE SET sku_id = EXCLUDED.sku_id, fator = EXCLUDED.fator, updated_at = now();
    END IF;
  END LOOP;

  -- Mesma entrada do Mercatto (custo médio, preço de custo, validade, tipo 'compra').
  PERFORM public.p7mercatto_entrada(
    v, v_entradas, COALESCE(v_forn, ''), COALESCE(v_numero, ''),
    NULLIF(p_nota->>'data', '')::date,
    'Importada da nota fiscal' || COALESCE(' ' || NULLIF(p_nota->>'chave', ''), '')
  );

  -- Preço de venda dos produtos já existentes que o gerente marcou para atualizar.
  UPDATE public.skus_estoque s
     SET preco_venda = (x->>'preco')::numeric
    FROM jsonb_array_elements(v_precos) x
   WHERE s.id = (x->>'id')::uuid AND s.empresa_id = v;

  INSERT INTO public.p7mercatto_notas_entrada (
    empresa_id, identificador, chave, numero, serie, emissao, fornecedor_nome, fornecedor_cnpj,
    valor_total, origem, itens, operador
  ) VALUES (
    v, v_ident, NULLIF(p_nota->>'chave', ''), v_numero, NULLIF(p_nota->>'serie', ''),
    NULLIF(p_nota->>'emissao', '')::date, v_forn, NULLIF(v_cnpj, ''),
    COALESCE(NULLIF(p_nota->>'valor_total', '')::numeric, 0), NULLIF(p_nota->>'origem', ''),
    jsonb_array_length(v_entradas), COALESCE(p_operador, '')
  ) RETURNING id INTO v_nota;

  RETURN jsonb_build_object('nota_id', v_nota, 'itens', jsonb_array_length(v_entradas), 'produtos_novos', v_novos);
END;
$fn$;

DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname IN ('p7mercatto_nota_vinculos', 'p7mercatto_importar_nota')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO anon, authenticated', f.assinatura);
  END LOOP;
END $$;
