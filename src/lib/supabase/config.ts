const DEFAULT_SUPABASE_URL =
  'https://vvhekzpvcvvzerbonyvb.supabase.co';

const DEFAULT_SUPABASE_KEY =
  'sb_publishable_eXvo5xU1g3IdQlW9aL0BFg_gJIJgRgk';

export function getSupabaseConfig() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    DEFAULT_SUPABASE_URL;

  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    DEFAULT_SUPABASE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'Supabase URL or Publishable Key is missing.'
    );
  }

  return {
    supabaseUrl,
    supabaseKey,
  };
}