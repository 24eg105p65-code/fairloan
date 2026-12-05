import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://vvhekzpvcvvzerbonyvb.supabase.co';
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ2aGVrenB2Y3Z2emVyYm9ueXZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMDYwMzgsImV4cCI6MjExMTg4MjAzOH0.2LCtH3SbnjUN8-O4PbdAhzrAWMLHdOSPygS8xUn0VCk';

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}