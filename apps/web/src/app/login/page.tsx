"use client";

import { useQuery } from "@tanstack/react-query";

import Loader from "@/components/loader";
import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";
import { useTRPC } from "@/utils/trpc";

export default function LoginPage() {
  const trpc = useTRPC();
  const signupOpen = useQuery(trpc.signupOpen.queryOptions());

  if (signupOpen.isLoading) {
    return <Loader />;
  }

  // The first visitor creates the admin account; afterwards only sign-in is available.
  return signupOpen.data ? <SignUpForm /> : <SignInForm />;
}
