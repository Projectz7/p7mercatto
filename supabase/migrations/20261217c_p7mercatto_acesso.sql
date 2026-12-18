-- ============================================================
-- P7Mercatto — registro no ecossistema P7Store (mesmo banco).
-- 1) Todos os perfis existentes ganham o app (validar_app_token exige).
-- 2) Novas empresas recebem 15 dias de trial.
-- 3) Backfill para empresas já cadastradas.
-- 4) Liberação na loja para quem usa lista explícita de apps.
-- ============================================================

INSERT INTO public.perfil_apps (perfil_id, app_id)
SELECT id, 'p7mercatto' FROM public.perfis_acesso
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.criar_empresa_com_trial(p_dono_email TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_existing_id UUID;
  v_empresa_id UUID;
BEGIN
  SELECT id INTO v_existing_id FROM public.empresa WHERE dono_email = p_dono_email LIMIT 1;
  IF v_existing_id IS NOT NULL THEN
    RETURN v_existing_id;
  END IF;

  INSERT INTO public.empresa (nome, dono_email)
  VALUES ('Minha Empresa', p_dono_email)
  RETURNING id INTO v_empresa_id;

  INSERT INTO public.empresa_apps (empresa_id, app_id, ativo, data_expiracao)
  VALUES
    (v_empresa_id, 'serralheiro', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'business-compass', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'precicalc', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'serviflux', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'projectstore', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'digest', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'atendia', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'planseven', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'fulltame', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'p7social', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'horacerta', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'orvian', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'p7vision', true, NOW() + INTERVAL '15 days'),
    (v_empresa_id, 'p7mercatto', true, NOW() + INTERVAL '15 days');

  RETURN v_empresa_id;
END;
$$;

INSERT INTO public.empresa_apps (empresa_id, app_id, ativo, data_expiracao)
SELECT e.id, 'p7mercatto', true, NOW() + INTERVAL '15 days'
FROM public.empresa e
WHERE NOT EXISTS (
  SELECT 1 FROM public.empresa_apps ea
  WHERE ea.empresa_id = e.id AND ea.app_id = 'p7mercatto'
);

UPDATE public.config_admin
   SET apps_liberados = COALESCE(apps_liberados, '[]'::jsonb) || '"p7mercatto"'::jsonb
 WHERE id = 1
   AND apps_liberados IS NOT NULL
   AND jsonb_typeof(apps_liberados) = 'array'
   AND NOT (apps_liberados ? 'p7mercatto');
