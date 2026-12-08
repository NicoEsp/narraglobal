import { useRef, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { NARRACHAT_ADMIN } from '@/lib/enlaces';

/* Abre el admin de NarraChat ya logueado, sin otro email. Manda el access token
   de esta sesión por POST (nunca en la URL) a /admin/auth/handoff, que lo valida
   con Supabase, chequea admin_emails y abre una sesión propia de NarraChat. */
const AbrirNarrachat = ({ sesion }: { sesion: Session }) => {
  const form = useRef<HTMLFormElement>(null);
  const token = useRef<HTMLInputElement>(null);

  const alEnviar = async (e: FormEvent<HTMLFormElement>) => {
    const vence = (sesion.expires_at ?? 0) * 1000;
    if (vence - Date.now() > 60_000) {
      // El envío sigue solo: como sale del clic, el navegador deja abrir la pestaña nueva.
      if (token.current) token.current.value = sesion.access_token;
      return;
    }
    // Token por vencer (pestaña dormida): lo renovamos y seguimos en esta misma
    // pestaña, porque después de esperar el navegador ya no deja abrir otra.
    e.preventDefault();
    const { data, error } = await supabase.auth.refreshSession();
    // Sin refs, el admin cambió de página mientras se renovaba: no lo sacamos de ahí.
    if (!form.current || !token.current) return;
    if (error || !data.session) {
      window.location.assign(NARRACHAT_ADMIN + '/admin/login');
      return;
    }
    token.current.value = data.session.access_token;
    form.current.target = '_self';
    form.current.submit();
  };

  return (
    <form
      ref={form}
      className="bo-app"
      method="post"
      action={NARRACHAT_ADMIN + '/admin/auth/handoff'}
      target="_blank"
      onSubmit={alEnviar}
    >
      <input ref={token} type="hidden" name="access_token" defaultValue="" />
      <button type="submit" className="salir" title="Abrir el admin de NarraChat en otra pestaña">
        NarraChat ↗
      </button>
    </form>
  );
};

export default AbrirNarrachat;
