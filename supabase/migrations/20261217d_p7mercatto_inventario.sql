-- P7Mercatto — inventário: ajusta o saldo ao que foi contado e registra a diferença.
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

DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'p7mercatto_inventario'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO anon, authenticated', f.assinatura);
  END LOOP;
END $$;
