-- Seguimiento del ciclo: situación de la clienta (registra su ciclo, prefiere no
-- compartirlo, menopausia o posmenopausia). Ya no se pregunta por anticonceptivos.
alter table public.cycle_settings
  add column if not exists status text not null default 'ciclo'
  check (status in ('ciclo', 'no_compartir', 'menopausia', 'posmenopausia'));

comment on column public.cycle_settings.hormonal_contraception is 'Obsoleta: ya no se pregunta (dic 2026).';
