import type { ProStatus } from '@/lib/pro';

export const PRO_STATUS_LABEL: Record<ProStatus, string> = {
  en_attente: 'À vérifier',
  approuve: 'Validé',
  refuse: 'Refusé',
  suspendu: 'Suspendu',
};

export const PRO_STATUS_BADGE: Record<ProStatus, string> = {
  en_attente: 'bg-sky-500/15 text-sky-300',
  approuve: 'bg-emerald-500/15 text-emerald-300',
  refuse: 'bg-red-500/15 text-red-300',
  suspendu: 'bg-white/10 text-muted',
};
