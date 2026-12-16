import { Globe, Mail, MessageCircle } from 'lucide-react';

const WHATSAPP_URL =
  'https://wa.me/5551981052766?text=Ol%C3%A1!%20Falo%20sobre%20o%20Rep%C3%B5e%20A%C3%AD.';
const EMAIL_ADDRESS = 'rotajustadigital@gmail.com';
const SITE_URL = 'https://rotajustadigital.com.br';

interface SupportContactSectionProps {
  variant?: 'footer' | 'card';
}

export function SupportContactSection({
  variant = 'footer',
}: SupportContactSectionProps) {
  if (variant === 'card') {
    return (
      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 min-w-0">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Suporte / Contato
        </h3>
        <div className="flex flex-col gap-1.5 text-xs text-slate-600 min-w-0">
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-slate-700 hover:text-[#059669] transition-colors py-0.5 min-w-0"
          >
            <MessageCircle className="w-3.5 h-3.5 text-[#059669] shrink-0" />
            <span className="truncate">WhatsApp: (51) 98105-2766</span>
          </a>
          <a
            href={`mailto:${EMAIL_ADDRESS}`}
            className="inline-flex items-center gap-2 text-slate-700 hover:text-[#059669] transition-colors py-0.5 min-w-0"
          >
            <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">E-mail: {EMAIL_ADDRESS}</span>
          </a>
          <a
            href={SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-slate-700 hover:text-[#059669] transition-colors py-0.5 min-w-0"
          >
            <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">Site do ecossistema: {SITE_URL}</span>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] sm:text-xs text-slate-500 min-w-0">
      <span className="font-semibold text-slate-600 shrink-0">
        Suporte / Contato:
      </span>
      <a
        href={WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 hover:text-[#059669] transition-colors min-w-0"
      >
        <MessageCircle className="w-3.5 h-3.5 text-[#059669] shrink-0" />
        <span>WhatsApp: (51) 98105-2766</span>
      </a>
      <a
        href={`mailto:${EMAIL_ADDRESS}`}
        className="inline-flex items-center gap-1 hover:text-[#059669] transition-colors min-w-0 break-all"
      >
        <Mail className="w-3.5 h-3.5 shrink-0" />
        <span>{EMAIL_ADDRESS}</span>
      </a>
      <a
        href={SITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 hover:text-[#059669] transition-colors min-w-0 break-all"
      >
        <Globe className="w-3.5 h-3.5 shrink-0" />
        <span>{SITE_URL}</span>
      </a>
    </div>
  );
}
