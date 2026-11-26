import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "@/auth/auth.config";
import { authorizeCredentials } from "@/auth/authorize";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
        role: {},
      },
      // Validation, rate limiting, constant-time-ish lookup and the role check
      // live in src/auth/authorize.ts (unit tested in tests/login-security.test.ts).
      authorize: (credentials, request) => authorizeCredentials(credentials, request),
    }),
  ],
});
