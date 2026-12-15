'use client';

import { useAuth } from '@/lib/auth/AuthContext';
import { postAuthPath } from '@/lib/auth/routes';
import { Hero } from '@/components/landing/Hero';
import { HowItWorks } from '@/components/landing/HowItWorks';
import { Features } from '@/components/landing/Features';
import { StorefrontPreview } from '@/components/landing/StorefrontPreview';
import { Plans } from '@/components/landing/Plans';
import { Faq } from '@/components/landing/Faq';
import { FinalCta } from '@/components/landing/FinalCta';
import { Footer } from '@/components/landing/Footer';
import { FloatingNav } from '@/components/landing/FloatingNav';
import { useReveal } from '@/components/landing/useReveal';
import { usePressOrigin } from '@/components/landing/usePressOrigin';

export default function RootPage() {
  const { status, user, isVerified, store } = useAuth();
  useReveal();
  usePressOrigin();

  // A landing é pública: quem já está logado também a vê, com um atalho para continuar no app.
  const appHref = status === 'signedIn' ? postAuthPath(user?.whatsapp ?? null, isVerified, store) : null;

  return (
    <>
      <FloatingNav appHref={appHref} />
      <Hero appHref={appHref} />
      <HowItWorks />
      <Features appHref={appHref} />
      <StorefrontPreview />
      <Plans />
      <Faq />
      <FinalCta appHref={appHref} />
      <Footer />
    </>
  );
}
