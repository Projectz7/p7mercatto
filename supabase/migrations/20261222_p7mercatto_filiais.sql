-- ============================================================
-- P7Mercatto — Filiais (lojas / pontos de venda) — 21/12/2026.
-- Aplicar DEPOIS de 20261219_p7mercatto_fase2.sql e 20261221_p7mercatto_nota.sql.
--
-- Modelo (Galego): uma empresa (um CNPJ, uma assinatura, um DiGest, um PreciCalc)
-- com várias filiais no Mercatto. Cada filial tem estoque, vendas e caixa separados.
-- O operador usa a própria conta em qualquer filial: quem define a filial é a MÁQUINA,
-- que manda o cabeçalho x-filial-id em cada chamada.
--
-- Como funciona (sem reescrever as funções de venda/entrada/saída):
-- 1) Tabela p7mercatto_filiais e coluna filial_id (opcional) em pdv_vendas,
--    entradas_estoque, saidas_estoque, lancamentos_caixa e p7mercatto_notas_entrada.
-- 2) Um gatilho preenche filial_id com a filial do cabeçalho, só se ela for da
--    mesma empresa. Sem cabeçalho (DiGest, PreciCalc, empresa sem filial) nada muda.
-- 3) p7mercatto_estoque_filial guarda a quantidade por filial, mantida por gatilhos
--    nas entradas/saídas que têm filial. skus_estoque.quantidade_sistema continua
--    sendo o TOTAL da empresa (o DiGest segue igual).
-- 4) Ao cadastrar a PRIMEIRA filial, o estoque atual inteiro passa para ela.
-- 5) Inventário e fechamento de caixa passam a respeitar a filial da máquina
--    (o operador fecha o próprio caixa do dia);
--    o estorno do cancelamento vai para a filial da venda.
--    (Corrige também o inventário: a coluna alerta é boolean.)
-- 6) Transferência entre filiais (saída numa, entrada na outra; total não muda).
-- 7) Funcionário em todas as lojas por padrão; o gerente pode limitar a lojas específicas
--    (p7mercatto_funcionario_filiais). O banco recusa movimento em loja não liberada.
-- Não apaga nem altera dados existentes.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.p7mercatto_filiais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresa(id) ON DELETE CASCADE,
  nome text NOT NULL,
  endereco text,
  telefone text,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_p7mercatto_filiais_empresa ON public.p7mercatto_filiais (empresa_id);

CREATE TABLE IF NOT EXISTS public.p7mercatto_estoque_filial (
  empresa_id uuid NOT NULL REFERENCES public.empresa(id) ON DELETE CASCADE,
  filial_id uuid NOT NULL REFERENCES public.p7mercatto_filiais(id) ON DELETE CASCADE,
  sku_id uuid NOT NULL REFERENCES public.skus_estoque(id) ON DELETE CASCADE,
  quantidade numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (filial_id, sku_id)
);
CREATE INDEX IF NOT EXISTS idx_p7mercatto_estoque_filial_empresa ON public.p7mercatto_estoque_filial (empresa_id);

ALTER TABLE public.p7mercatto_filiais ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p7mercatto_estoque_filial ENABLE ROW LEVEL SECURITY;

-- Lojas liberadas por funcionário. Sem linhas = pode trabalhar em todas.
CREATE TABLE IF NOT EXISTS public.p7mercatto_funcionario_filiais (
  empresa_id uuid NOT NULL REFERENCES public.empresa(id) ON DELETE CASCADE,
  funcionario_id uuid NOT NULL REFERENCES public.funcionarios(id) ON DELETE CASCADE,
  filial_id uuid NOT NULL REFERENCES public.p7mercatto_filiais(id) ON DELETE CASCADE,
  PRIMARY KEY (funcionario_id, filial_id)
);
ALTER TABLE public.p7mercatto_funcionario_filiais ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pdv_vendas ADD COLUMN IF NOT EXISTS filial_id uuid;
ALTER TABLE public.entradas_estoque ADD COLUMN IF NOT EXISTS filial_id uuid;
ALTER TABLE public.saidas_estoque ADD COLUMN IF NOT EXISTS filial_id uuid;
ALTER TABLE public.lancamentos_caixa ADD COLUMN IF NOT EXISTS filial_id uuid;
ALTER TABLE public.p7mercatto_notas_entrada ADD COLUMN IF NOT EXISTS filial_id uuid;
CREATE INDEX IF NOT EXISTS idx_pdv_vendas_filial ON public.pdv_vendas (filial_id) WHERE filial_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lancamentos_filial ON public.lancamentos_caixa (filial_id) WHERE filial_id IS NOT NULL;

-- Filial enviada pela máquina, validada contra a empresa. NULL quando não há.
CREATE OR REPLACE FUNCTION public.p7mercatto_filial_atual(p_empresa uuid)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_txt text;
  v_id uuid;
BEGIN
  IF p_empresa IS NULL THEN RETURN NULL; END IF;
  BEGIN
    v_txt := current_setting('request.headers', true)::json ->> 'x-filial-id';
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF v_txt IS NULL OR v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NULL;
  END IF;
  SELECT id INTO v_id FROM public.p7mercatto_filiais
   WHERE id = v_txt::uuid AND empresa_id = p_empresa AND ativo = true;
  RETURN v_id;
END;
$fn$;

-- Funcionário que entrou pelo link do Mercatto (NULL para o dono / gestor pela P7Store).
CREATE OR REPLACE FUNCTION public.p7mercatto_funcionario_atual()
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_token text;
  v_id uuid;
BEGIN
  BEGIN
    v_token := current_setting('request.headers', true)::json ->> 'x-empresa-token';
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF v_token IS NULL OR v_token = '' THEN RETURN NULL; END IF;
  SELECT fat.funcionario_id INTO v_id
    FROM public.funcionario_app_tokens fat
   WHERE fat.token = v_token AND fat.app_id = 'p7mercatto'
   LIMIT 1;
  RETURN v_id;
END;
$fn$;

-- Lojas liberadas para quem está usando. NULL = todas.
CREATE OR REPLACE FUNCTION public.p7mercatto_filiais_permitidas(p_empresa uuid)
RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_func uuid := public.p7mercatto_funcionario_atual();
  v_lista uuid[];
BEGIN
  IF v_func IS NULL THEN RETURN NULL; END IF;
  SELECT array_agg(ff.filial_id) INTO v_lista
    FROM public.p7mercatto_funcionario_filiais ff
    JOIN public.p7mercatto_filiais f ON f.id = ff.filial_id AND f.ativo = true
   WHERE ff.funcionario_id = v_func AND ff.empresa_id = p_empresa;
  RETURN v_lista;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_tg_filial_padrao()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_permitidas uuid[];
BEGIN
  IF NEW.filial_id IS NULL AND NEW.empresa_id IS NOT NULL THEN
    NEW.filial_id := public.p7mercatto_filial_atual(NEW.empresa_id);
    IF NEW.filial_id IS NOT NULL THEN
      v_permitidas := public.p7mercatto_filiais_permitidas(NEW.empresa_id);
      IF v_permitidas IS NOT NULL AND NOT (NEW.filial_id = ANY (v_permitidas)) THEN
        RAISE EXCEPTION 'Você não está liberado para trabalhar nesta filial. Fale com o gerente.';
      END IF;
    END IF;
  ELSIF NEW.filial_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.p7mercatto_filiais WHERE id = NEW.filial_id AND empresa_id = NEW.empresa_id
  ) THEN
    NEW.filial_id := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS tg_p7mercatto_filial ON public.pdv_vendas;
CREATE TRIGGER tg_p7mercatto_filial BEFORE INSERT ON public.pdv_vendas
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_filial_padrao();
DROP TRIGGER IF EXISTS tg_p7mercatto_filial ON public.entradas_estoque;
CREATE TRIGGER tg_p7mercatto_filial BEFORE INSERT ON public.entradas_estoque
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_filial_padrao();
DROP TRIGGER IF EXISTS tg_p7mercatto_filial ON public.saidas_estoque;
CREATE TRIGGER tg_p7mercatto_filial BEFORE INSERT ON public.saidas_estoque
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_filial_padrao();
DROP TRIGGER IF EXISTS tg_p7mercatto_filial ON public.lancamentos_caixa;
CREATE TRIGGER tg_p7mercatto_filial BEFORE INSERT ON public.lancamentos_caixa
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_filial_padrao();
DROP TRIGGER IF EXISTS tg_p7mercatto_filial ON public.p7mercatto_notas_entrada;
CREATE TRIGGER tg_p7mercatto_filial BEFORE INSERT ON public.p7mercatto_notas_entrada
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_filial_padrao();

-- Soma (ou tira) quantidade do estoque da filial.
CREATE OR REPLACE FUNCTION public.p7mercatto_mover_filial(p_empresa uuid, p_filial uuid, p_sku uuid, p_qtd numeric)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
BEGIN
  IF p_filial IS NULL OR p_sku IS NULL OR COALESCE(p_qtd, 0) = 0 THEN RETURN; END IF;
  INSERT INTO public.p7mercatto_estoque_filial (empresa_id, filial_id, sku_id, quantidade, updated_at)
  VALUES (p_empresa, p_filial, p_sku, p_qtd, now())
  ON CONFLICT (filial_id, sku_id)
  DO UPDATE SET quantidade = public.p7mercatto_estoque_filial.quantidade + EXCLUDED.quantidade, updated_at = now();
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_tg_estoque_filial()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_sinal numeric := CASE WHEN TG_TABLE_NAME = 'entradas_estoque' THEN 1 ELSE -1 END;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.p7mercatto_mover_filial(NEW.empresa_id, NEW.filial_id, NEW.sku_id, v_sinal * COALESCE(NEW.quantidade, 0));
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.p7mercatto_mover_filial(OLD.empresa_id, OLD.filial_id, OLD.sku_id, -v_sinal * COALESCE(OLD.quantidade, 0));
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$fn$;

-- Cancelamento de venda marca a saída como cancelada: devolve à filial.
CREATE OR REPLACE FUNCTION public.p7mercatto_tg_saida_cancelada()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
BEGIN
  IF COALESCE(NEW.cancelado, false) = true AND COALESCE(OLD.cancelado, false) = false THEN
    PERFORM public.p7mercatto_mover_filial(NEW.empresa_id, NEW.filial_id, NEW.sku_id, COALESCE(NEW.quantidade, 0));
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS tg_p7mercatto_estoque_filial ON public.entradas_estoque;
CREATE TRIGGER tg_p7mercatto_estoque_filial AFTER INSERT OR DELETE ON public.entradas_estoque
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_estoque_filial();
DROP TRIGGER IF EXISTS tg_p7mercatto_estoque_filial ON public.saidas_estoque;
CREATE TRIGGER tg_p7mercatto_estoque_filial AFTER INSERT OR DELETE ON public.saidas_estoque
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_estoque_filial();
DROP TRIGGER IF EXISTS tg_p7mercatto_saida_cancelada ON public.saidas_estoque;
CREATE TRIGGER tg_p7mercatto_saida_cancelada AFTER UPDATE OF cancelado ON public.saidas_estoque
  FOR EACH ROW EXECUTE FUNCTION public.p7mercatto_tg_saida_cancelada();

-- Filiais e estoque por filial (para o app).
CREATE OR REPLACE FUNCTION public.p7mercatto_filiais_carregar(p_empresa uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
BEGIN
  RETURN jsonb_build_object(
    'filiais', COALESCE((
      SELECT jsonb_agg(to_jsonb(f) ORDER BY f.created_at)
        FROM public.p7mercatto_filiais f WHERE f.empresa_id = v
    ), '[]'::jsonb),
    'estoque', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('filial_id', e.filial_id, 'sku_id', e.sku_id, 'quantidade', e.quantidade))
        FROM public.p7mercatto_estoque_filial e WHERE e.empresa_id = v
    ), '[]'::jsonb),
    'permitidas', to_jsonb(public.p7mercatto_filiais_permitidas(v))
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.p7mercatto_salvar_filial(p_empresa uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_id uuid := NULLIF(p_dados->>'id', '')::uuid;
  v_primeira boolean;
  v_linha jsonb;
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  IF NULLIF(TRIM(COALESCE(p_dados->>'nome', '')), '') IS NULL THEN
    RAISE EXCEPTION 'Nome da filial é obrigatório';
  END IF;

  IF v_id IS NOT NULL THEN
    UPDATE public.p7mercatto_filiais
       SET nome = TRIM(p_dados->>'nome'),
           endereco = NULLIF(p_dados->>'endereco', ''),
           telefone = NULLIF(p_dados->>'telefone', ''),
           ativo = COALESCE((p_dados->>'ativo')::boolean, ativo)
     WHERE id = v_id AND empresa_id = v
     RETURNING to_jsonb(p7mercatto_filiais.*) INTO v_linha;
    IF v_linha IS NULL THEN RAISE EXCEPTION 'Filial não encontrada'; END IF;
    RETURN v_linha;
  END IF;

  v_primeira := NOT EXISTS (SELECT 1 FROM public.p7mercatto_filiais WHERE empresa_id = v);
  INSERT INTO public.p7mercatto_filiais (empresa_id, nome, endereco, telefone)
  VALUES (v, TRIM(p_dados->>'nome'), NULLIF(p_dados->>'endereco', ''), NULLIF(p_dados->>'telefone', ''))
  RETURNING id, to_jsonb(p7mercatto_filiais.*) INTO v_id, v_linha;

  -- A primeira filial recebe todo o estoque atual da empresa.
  IF v_primeira THEN
    INSERT INTO public.p7mercatto_estoque_filial (empresa_id, filial_id, sku_id, quantidade)
    SELECT v, v_id, s.id, COALESCE(s.quantidade_sistema, 0)
      FROM public.skus_estoque s
     WHERE s.empresa_id = v AND COALESCE(s.quantidade_sistema, 0) <> 0
    ON CONFLICT (filial_id, sku_id) DO NOTHING;
  END IF;
  RETURN v_linha;
END;
$fn$;

-- Transferência entre filiais: saída na origem e entrada no destino. O total não muda.
CREATE OR REPLACE FUNCTION public.p7mercatto_transferir(
  p_empresa uuid, p_origem uuid, p_destino uuid, p_itens jsonb, p_observacao text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_item jsonb;
  v_sku uuid;
  v_qtd numeric;
  v_custo numeric;
  v_o text;
  v_d text;
  v_count int := 0;
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  SELECT nome INTO v_o FROM public.p7mercatto_filiais WHERE id = p_origem AND empresa_id = v;
  SELECT nome INTO v_d FROM public.p7mercatto_filiais WHERE id = p_destino AND empresa_id = v;
  IF v_o IS NULL OR v_d IS NULL OR p_origem = p_destino THEN
    RAISE EXCEPTION 'Escolha duas filiais diferentes';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_sku := NULLIF(v_item->>'id', '')::uuid;
    v_qtd := COALESCE(NULLIF(v_item->>'quantidade', '')::numeric, 0);
    IF v_sku IS NULL OR v_qtd <= 0 THEN RAISE EXCEPTION 'Item de transferência inválido'; END IF;
    SELECT COALESCE(custo_medio, preco_custo, 0) INTO v_custo
      FROM public.skus_estoque WHERE id = v_sku AND empresa_id = v;
    IF v_custo IS NULL THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;

    INSERT INTO public.saidas_estoque (
      empresa_id, sku_id, quantidade, custo_unitario, custo_total,
      destino, data_saida, observacao, tipo_saida, filial_id
    ) VALUES (v, v_sku, v_qtd, v_custo, v_qtd * v_custo, 'Filial ' || v_d,
              CURRENT_DATE, COALESCE(p_observacao, ''), 'transferencia', p_origem);
    INSERT INTO public.entradas_estoque (
      empresa_id, sku_id, quantidade, custo_unitario, custo_total,
      fornecedor, nota_fiscal, data_entrada, observacao, tipo_entrada, filial_id
    ) VALUES (v, v_sku, v_qtd, v_custo, v_qtd * v_custo, 'Filial ' || v_o, '',
              CURRENT_DATE, COALESCE(p_observacao, ''), 'transferencia', p_destino);
    v_count := v_count + 1;
  END LOOP;
  RETURN jsonb_build_object('itens', v_count, 'tipo', 'transferencia');
END;
$fn$;

-- Inventário: com filial na máquina, conta o estoque DAQUELA filial e ajusta o total pela diferença.
CREATE OR REPLACE FUNCTION public.p7mercatto_inventario(
  p_empresa uuid, p_itens jsonb, p_observacao text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_filial uuid := public.p7mercatto_filial_atual(v);
  v_item jsonb;
  v_sku uuid;
  v_fisico numeric;
  v_sistema numeric;
  v_total numeric;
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
      INTO v_nome, v_total, v_custo
      FROM public.skus_estoque WHERE id = v_sku AND empresa_id = v FOR UPDATE;
    IF v_nome IS NULL THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;

    IF v_filial IS NOT NULL THEN
      SELECT COALESCE(quantidade, 0) INTO v_sistema
        FROM public.p7mercatto_estoque_filial WHERE filial_id = v_filial AND sku_id = v_sku;
      v_sistema := COALESCE(v_sistema, 0);
    ELSE
      v_sistema := v_total;
    END IF;
    v_diff := v_fisico - v_sistema;

    UPDATE public.skus_estoque
       SET quantidade_fisica = CASE WHEN v_filial IS NULL THEN v_fisico ELSE quantidade_fisica END,
           divergencia = v_diff,
           quantidade_sistema = v_total + v_diff,
           valor_total = (v_total + v_diff) * v_custo,
           alerta = CASE WHEN v_diff <> 0 THEN true ELSE alerta END
     WHERE id = v_sku AND empresa_id = v;

    -- As linhas abaixo recebem a filial pelo gatilho e ajustam o estoque da filial.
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

-- Fechamento: com filial na máquina, soma só o caixa daquela filial.
-- Gerente fecha o caixa da loja; o operador (perfil caixa) fecha só o próprio caixa do dia.
CREATE OR REPLACE FUNCTION public.p7mercatto_fechar_caixa(
  p_empresa uuid, p_operador text DEFAULT '', p_observacao text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
  v_filial uuid := public.p7mercatto_filial_atual(v);
  v_gerente boolean := public.p7mercatto_eh_gerente();
  v_operador text;
  v_total numeric;
  v_inicio timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
BEGIN
  IF NOT v_gerente THEN
    SELECT nome INTO v_operador FROM public.funcionarios
     WHERE id = public.p7mercatto_funcionario_atual() AND empresa_id = v;
    IF v_operador IS NULL THEN
      RAISE EXCEPTION 'Entre com o seu acesso de funcionário para fechar o seu caixa';
    END IF;
  END IF;
  SELECT COALESCE(sum(valor), 0) INTO v_total
    FROM public.lancamentos_caixa
   WHERE empresa_id = v AND created_at >= v_inicio
     AND tipo_movimento IN ('entrada', 'saida')
     AND (v_filial IS NULL OR filial_id = v_filial)
     AND (v_gerente OR operador = v_operador);
  INSERT INTO public.lancamentos_caixa (
    empresa_id, data, categoria, descricao, valor, meio_transacao,
    tipo_movimento, forma_pagamento, operador, observacao
  ) VALUES (v, now(), 'Fechamento', CASE WHEN v_gerente THEN 'Fechamento do dia' ELSE 'Fechamento do caixa de ' || v_operador END,
            0, 'caixa', 'fechamento', 'caixa', COALESCE(v_operador, p_operador, ''), p_observacao);
  RETURN jsonb_build_object('total', v_total, 'fechado_em', now());
END;
$fn$;

-- Cancelamento: o estorno vai para a mesma filial da venda (cancelar de qualquer máquina).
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
    data_pagamento_recebimento, venda_id, tipo_movimento, forma_pagamento, operador, filial_id
  )
  SELECT l.empresa_id, now(), 'Estorno de venda', 'Estorno cupom ' || v_cupom, -l.valor,
         l.meio_transacao, now(), l.venda_id, 'saida', l.forma_pagamento,
         COALESCE(auth.jwt()->>'email', ''), l.filial_id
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

-- Funcionários da empresa (cadastro da P7Store) com as lojas liberadas no Mercatto.
CREATE OR REPLACE FUNCTION public.p7mercatto_funcionarios_listar(p_empresa uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', fu.id, 'nome', fu.nome, 'is_gerente', COALESCE(fu.is_gerente, false), 'ativo', COALESCE(fu.ativo, true),
      'filiais', COALESCE((SELECT jsonb_agg(ff.filial_id) FROM public.p7mercatto_funcionario_filiais ff
                            WHERE ff.funcionario_id = fu.id AND ff.empresa_id = v), '[]'::jsonb)
    ) ORDER BY fu.nome)
      FROM public.funcionarios fu
     WHERE fu.empresa_id = v
  ), '[]'::jsonb);
END;
$fn$;

-- Define as lojas do funcionário. Lista vazia = liberado em todas.
CREATE OR REPLACE FUNCTION public.p7mercatto_funcionario_filiais_salvar(
  p_empresa uuid, p_funcionario uuid, p_filiais jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v uuid := public.p7mercatto_empresa_autorizada(p_empresa);
BEGIN
  IF NOT public.p7mercatto_eh_gerente() THEN
    RAISE EXCEPTION 'Somente dono ou gerente pode fazer isso';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.funcionarios WHERE id = p_funcionario AND empresa_id = v) THEN
    RAISE EXCEPTION 'Funcionário não encontrado';
  END IF;
  DELETE FROM public.p7mercatto_funcionario_filiais WHERE funcionario_id = p_funcionario AND empresa_id = v;
  INSERT INTO public.p7mercatto_funcionario_filiais (empresa_id, funcionario_id, filial_id)
  SELECT v, p_funcionario, f.id
    FROM public.p7mercatto_filiais f
   WHERE f.empresa_id = v
     AND f.id IN (SELECT (x #>> '{}')::uuid FROM jsonb_array_elements(COALESCE(p_filiais, '[]'::jsonb)) x)
  ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('funcionario_id', p_funcionario,
    'filiais', (SELECT COALESCE(jsonb_agg(filial_id), '[]'::jsonb) FROM public.p7mercatto_funcionario_filiais
                 WHERE funcionario_id = p_funcionario AND empresa_id = v));
END;
$fn$;

-- Funções internas dos gatilhos não ficam expostas na API.
REVOKE ALL ON FUNCTION public.p7mercatto_tg_filial_padrao() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7mercatto_tg_estoque_filial() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7mercatto_tg_saida_cancelada() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7mercatto_mover_filial(uuid, uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7mercatto_filial_atual(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7mercatto_funcionario_atual() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.p7mercatto_filiais_permitidas(uuid) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname IN (
       'p7mercatto_filiais_carregar', 'p7mercatto_salvar_filial', 'p7mercatto_transferir',
       'p7mercatto_inventario', 'p7mercatto_fechar_caixa', 'p7mercatto_cancelar_venda',
       'p7mercatto_funcionarios_listar', 'p7mercatto_funcionario_filiais_salvar'
     )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO anon, authenticated', f.assinatura);
  END LOOP;
END $$;
