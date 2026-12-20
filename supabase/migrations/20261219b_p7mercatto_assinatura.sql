-- ============================================================
-- P7Mercatto — status da liberação (19/12/2026).
-- Aplicar DEPOIS de 20261219_p7mercatto_fase2.sql.
-- p7mercatto_carregar passa a devolver "assinatura" (liberado / ativo / expira_em)
-- lido de empresa_apps (app_id = 'p7mercatto'), que é controlado pela conta ADM
-- da P7Store. O app mostra a tela de bloqueio quando liberado = false.
-- Não cria nem altera linhas em empresa_apps.
-- ============================================================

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
    'assinatura', (
      SELECT jsonb_build_object(
        -- Mesma regra dos outros apps da P7Store: precisa estar ativo e com validade no futuro.
        'liberado', COALESCE(ea.ativo, false) AND COALESCE(ea.data_expiracao > now(), false),
        'ativo', COALESCE(ea.ativo, false),
        'expira_em', ea.data_expiracao
      )
      FROM (SELECT 1) x
      LEFT JOIN public.empresa_apps ea
        ON ea.empresa_id = v AND ea.app_id = 'p7mercatto'
    ),
    'config', COALESCE((
      SELECT CASE WHEN public.p7mercatto_eh_gerente() THEN dados ELSE dados - 'fiscal_chave' END
        FROM public.p7mercatto_config WHERE empresa_id = v
    ), '{}'::jsonb)
  ) INTO r;
  RETURN r;
END;
$fn$;

DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'p7mercatto_carregar'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO anon, authenticated', f.assinatura);
  END LOOP;
END $$;
