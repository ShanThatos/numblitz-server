-- To undo: make the view as in 20270102134500, then drop the trigger, its function, private.topic_links and the column.
alter table public.trick_pages add column builds_on text[] not null default '{}';

-- The printed explanations stay the same, so they needn't be drawn again.
alter table public.trick_pages disable trigger forget_printed_lessons;
update public.trick_pages pages
set lesson = jsonb_set(pages.lesson, '{sections}', (
  select jsonb_agg(case when new.id is null then parts.section
    else parts.section || jsonb_build_object('id', new.id, 'name', new.section_name) end order by parts.place)
  from jsonb_array_elements(pages.lesson -> 'sections') with ordinality parts (section, place)
  left join (values
    ('area_perimeter_volume', 4, 'circles', 'Area & Circumference of a Circle'),
    ('counting_probability', 3, 'combinations', 'Combinations'),
    ('divisors', 2, 'prime_factorization', 'Prime Factorization'),
    ('divisors', 4, 'sum', 'Sum of Divisors'),
    ('factoring_expanding', 3, 'factor', 'Factoring'),
    ('factoring_expanding', 4, 'special_products', 'Special Products'),
    ('multiply_divide_fractions', 2, 'multiply', 'Multiplying Fractions'),
    ('multiplying_by_11', 2, 'by_111', 'Multiplying by 111'),
    ('percent_of_number', 5, 'find_percent', 'Finding the Percent'),
    ('quadratic_roots', 3, 'complete_square', 'Completing the Square')
  ) as new (topic, place, id, section_name) on new.topic = models.name and new.place = parts.place
))
from public.mathgen_models models
where models.id = pages.model_id
  and models.name in ('area_perimeter_volume', 'counting_probability', 'divisors', 'factoring_expanding', 'multiply_divide_fractions', 'multiplying_by_11', 'percent_of_number', 'quadratic_roots');
alter table public.trick_pages enable trigger forget_printed_lessons;

create view private.topic_links as
select
  models.name || coalesce('/' || (parts.section ->> 'id'), '') as link,
  models.name as topic,
  models.category_name,
  models.hidden,
  coalesce(parts.section ->> 'name', pages.title) as title,
  parts.section ->> 'id' as section
from public.mathgen_models models
join public.trick_pages pages on pages.model_id = models.id
left join lateral (
  select null::jsonb as section
  union all
  select sections.section
  from jsonb_array_elements(pages.lesson -> 'sections') sections (section)
  where sections.section ? 'id'
) parts on true;

create function private.check_topic_links() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  broken text;
begin
  select models.name || ' -> ' || links.link into broken
  from public.trick_pages pages
  join public.mathgen_models models on models.id = pages.model_id
  cross join unnest(pages.builds_on) links (link)
  where not exists (select from private.topic_links linked where linked.link = links.link)
  limit 1;
  if broken is not null then
    raise exception 'A topic builds on a section that is not there: %', broken;
  end if;
  return null;
end;
$$;
revoke all on function private.check_topic_links() from public;
create trigger check_topic_links after insert or update of lesson, builds_on or delete on public.trick_pages
for each statement execute function private.check_topic_links();

update public.trick_pages pages set builds_on = new.builds_on::text[]
from (values
  ('multiplying_by_37', '{multiplying_by_11/by_111}'),
  ('dividing_by_11', '{multiplying_by_11,multiplying_by_11/by_111}'),
  ('adding_squares', '{squares,multiplying_by_101}'),
  ('midpoint_trick', '{squares}'),
  ('large_square_roots', '{squaring_ending_in_5,cubes_higher_powers}'),
  ('cubes_higher_powers', '{squares}'),
  ('3_digit_multiplication', '{2_digit_multiplication_foil}'),
  ('foil_multiplying_mixed_numbers_easy', '{2_digit_multiplication_foil,multiply_divide_fractions/multiply}'),
  ('adding_subtracting_fractions', '{least_common_multiple,simplifying_fractions}'),
  ('simplifying_fractions', '{greatest_common_divisor}'),
  ('multiply_divide_fractions', '{simplifying_fractions}'),
  ('least_common_multiple', '{greatest_common_divisor}'),
  ('greatest_common_divisor', '{divisors}'),
  ('divisors', '{prime_numbers}'),
  ('prime_numbers', '{divisibility_rules}'),
  ('relatively_prime', '{divisors/prime_factorization}'),
  ('perfect_numbers', '{divisors/sum}'),
  ('repeating_decimals', '{simplifying_fractions}'),
  ('percent_of_number', '{fractions_decimals_percents}'),
  ('percent_change', '{percent_of_number/find_percent}'),
  ('discounts_tax_tips', '{percent_of_number}'),
  ('profit_markup', '{percent_of_number}'),
  ('gross_net_income', '{percent_of_number}'),
  ('budgets_balances', '{percent_of_number}'),
  ('simple_interest', '{percent_of_number}'),
  ('compound_interest', '{simple_interest}'),
  ('exponential_growth', '{percent_change}'),
  ('whats_left', '{multiply_divide_fractions/multiply}'),
  ('working_together', '{adding_subtracting_fractions}'),
  ('proportions', '{simplifying_fractions}'),
  ('similar_shapes', '{proportions}'),
  ('scientific_notation', '{exponent_rules}'),
  ('negative_fractional_exponents', '{exponent_rules}'),
  ('logarithms', '{exponent_rules}'),
  ('simplifying_square_roots', '{squares}'),
  ('quadratic_roots', '{factoring_expanding/factor,simplifying_square_roots}'),
  ('vietas_formulas', '{quadratic_roots}'),
  ('fractions_with_x', '{factoring_expanding/factor}'),
  ('simons_factoring_trick', '{factoring_expanding/factor,divisors}'),
  ('squares_from_sum', '{factoring_expanding/special_products}'),
  ('equation_of_a_circle', '{quadratic_roots/complete_square}'),
  ('endless_roots', '{quadratic_roots}'),
  ('binomial_theorem', '{pascals_triangle,counting_probability/combinations}'),
  ('counting_probability', '{factorials}'),
  ('arrangements', '{factorials}'),
  ('stars_and_bars', '{counting_probability/combinations}'),
  ('grid_paths', '{counting_probability/combinations}'),
  ('probability_strategies', '{probability}'),
  ('expected_value', '{probability}'),
  ('geometric_probability', '{probability,area_perimeter_volume}'),
  ('overlapping_groups', '{least_common_multiple}'),
  ('inequalities', '{solving_for_x,counting_in_a_range}'),
  ('absolute_value', '{inequalities}'),
  ('triangle_inequality', '{counting_in_a_range}'),
  ('functions', '{solving_for_x}'),
  ('consecutive_numbers', '{solving_for_x}'),
  ('age_problems', '{solving_for_x}'),
  ('two_speeds', '{solving_for_x}'),
  ('two_equations', '{solving_for_x}'),
  ('add_all_equations', '{two_equations}'),
  ('sum_arithmetic_sequence', '{counting_in_a_range}'),
  ('sum_squares_cubes_1_to_n', '{sum_1_to_n}'),
  ('addition_subtraction_bases', '{converting_between_bases}'),
  ('multiply_divide_bases', '{addition_subtraction_bases}'),
  ('special_base_conversions', '{converting_between_bases}'),
  ('right_triangles', '{squares}'),
  ('special_right_triangles', '{right_triangles,simplifying_square_roots}'),
  ('sine_cosine_tangent', '{special_right_triangles}'),
  ('slope_midpoint_distance', '{right_triangles}'),
  ('parts_of_a_circle', '{right_triangles}'),
  ('circle_line_lengths', '{parts_of_a_circle}'),
  ('arcs_central_angles', '{area_perimeter_volume/circles}'),
  ('inscribed_angles', '{arcs_central_angles}'),
  ('circle_line_angles', '{arcs_central_angles}'),
  ('surface_area_volume', '{area_perimeter_volume}'),
  ('triangle_area_formulas', '{simplifying_square_roots}'),
  ('median_quartiles_spread', '{averages}'),
  ('estimating_roots', '{squares}')
) as new (name, builds_on)
join public.mathgen_models models on models.name = new.name
where pages.model_id = models.id;

create or replace view public.tricks_view as
select
  models.id,
  models.name,
  models.category_name,
  pages.title,
  pages.family,
  pages."order",
  pages.example,
  pages.typing,
  pages.lesson,
  (
    select case when pages.in_elementary or count(versions.elementary) > 0 then 'main' end
    from public.trick_versions versions
    where versions.trick = models.name
  ) as elementary,
  jsonb_build_object(
    'find', pages.lesson -> 'find',
    'tabs', (
      select jsonb_agg(jsonb_build_object(
        'label', parts.section -> 'label',
        'find', parts.section -> 'find',
        'problem', parts.section -> 'problem'
      ) order by parts.place)
      from jsonb_array_elements(pages.lesson -> 'sections') with ordinality parts (section, place)
    )
  ) as topics,
  pages.lesson ->> 'inside' as inside,
  pages.timed,
  pages.section,
  pages.short,
  pages.for_members and (select topics_locked from private.membership_switch) as for_members,
  pages.searched,
  (
    select jsonb_agg(jsonb_build_object(
      'name', others.name, 'category_name', others.category_name, 'title', other_pages.title
    ) order by array_position(pages.related, others.name))
    from public.mathgen_models others
    join public.trick_pages other_pages on other_pages.model_id = others.id
    where others.name = any (pages.related) and not others.hidden
  ) as related,
  (
    select jsonb_build_object('title', families.display_name, 'tab', families.tab)
    from public.trick_families families
    where families.name = pages.family
  ) as drawer,
  (
    select jsonb_agg(jsonb_build_object(
      'name', linked.topic, 'category_name', linked.category_name, 'title', linked.title, 'section', linked.section
    ) order by links.place)
    from unnest(pages.builds_on) with ordinality links (link, place)
    join private.topic_links linked on linked.link = links.link
    where not linked.hidden
  ) as builds_on,
  (
    select jsonb_object_agg(parts.section ->> 'id', parts.section ->> 'name')
    from jsonb_array_elements(pages.lesson -> 'sections') parts (section)
    where parts.section ? 'id'
  ) as sections
from public.mathgen_models models
join public.trick_pages pages on pages.model_id = models.id
where not models.hidden;
