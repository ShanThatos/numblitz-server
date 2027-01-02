update public.trick_pages
set lesson = replace(
  lesson::text,
  'Memorize the squares up to $25^{2} = 625$. They are in the table below.',
  'Memorize the squares up to $25^{2} = 625$, and three more: $26^{2} = 676$, $27^{2} = 729$ and $36^{2} = 1296$. They are in the table below.'
)::jsonb
where model_id = (select id from public.mathgen_models where name = 'squares');
