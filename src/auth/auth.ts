import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";
import { authConfig } from "@/auth/auth.config";
import { verifyPassword } from "@/auth/password";
import { loginSchema } from "@/validations/auth.schema";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
        role: {},
      },
      async authorize(credentials) {
        // 1. Validate the shape of the input
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;
        const { email, password, role } = parsed.data;

        // 2. Find the user in the database
        const user = await db.user.findUnique({ where: { email } });
        if (!user) return null;

        // 3. Check the password against the stored hash
        const passwordOk = await verifyPassword(password, user.passwordHash);
        if (!passwordOk) return null;

        // 4. The selected role must match the REAL role in the database
        if (user.role !== role) return null;

        // 5. Success: this object goes into the JWT via the jwt callback
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
});