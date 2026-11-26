import { vi } from "vitest";

// revalidatePath only works inside a real Next.js request. In unit tests it is
// replaced by a no-op spy, so server actions can be called directly.
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
