import { BookOpen, ExternalLink } from "lucide-react";
import type { CurrentUser } from "@/authorization/guards";
import { listLearningResources, listMistakeCategories } from "@/services/learning-resource.service";
import { getDeveloperLearningRecommendations } from "@/services/feedback-analysis.service";
import { humanize } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ToggleSection } from "@/components/ui/toggle-section";
import { PageHeader } from "@/components/layout/page-header";
import { LearningResourceForm } from "@/components/features/learning/learning-resource-form";
import { ResourceAdminActions } from "@/components/features/learning/resource-admin-actions";
import { RecommendationsList } from "@/components/features/learning/recommendations-list";

/**
 * Learning Resources, grouped by mistake category.
 * Everyone reads; admins add / edit / delete. Developers also see the
 * resources matched to their own recurring categories at the top.
 */
export async function LearningResourcesScreen({ user }: { user: CurrentUser }) {
  const isAdmin = user.role === "ADMIN";
  const [resources, categories, recommendations] = await Promise.all([
    listLearningResources(),
    listMistakeCategories(),
    user.role === "DEVELOPER" ? getDeveloperLearningRecommendations(user, user.id) : Promise.resolve(null),
  ]);
  const categoryOptions = categories.map((c) => ({ id: c.id, name: c.name }));

  const byCategory = new Map<string, typeof resources>();
  for (const r of resources) {
    byCategory.set(r.category.id, [...(byCategory.get(r.category.id) ?? []), r]);
  }
  // Admins see every category (to spot gaps); others only categories that have resources.
  const visibleCategories = categories.filter((c) => isAdmin || byCategory.has(c.id));

  return (
    <>
      <PageHeader title="Learning Resources" description="Articles and documentation linked to mistake categories." />

      {isAdmin ? (
        <div className="mb-6">
          <ToggleSection label="Add resource" variant="primary">
            <Card className="max-w-2xl">
              <CardContent>
                <LearningResourceForm categories={categoryOptions} />
              </CardContent>
            </Card>
          </ToggleSection>
        </div>
      ) : null}

      {recommendations ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Recommended for you</CardTitle>
            <CardDescription>Matched to categories that appear in at least two of your pull requests.</CardDescription>
          </CardHeader>
          <CardContent>
            <RecommendationsList recommendations={recommendations.recommendations} />
          </CardContent>
        </Card>
      ) : null}

      {visibleCategories.length === 0 ? (
        <EmptyState icon={BookOpen} title="No learning resources yet" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {visibleCategories.map((category) => {
            const items = byCategory.get(category.id) ?? [];
            return (
              <Card key={category.id}>
                <CardHeader>
                  <CardTitle>{category.name}</CardTitle>
                  {category.description ? <CardDescription>{category.description}</CardDescription> : null}
                </CardHeader>
                <CardContent>
                  {items.length === 0 ? (
                    <p className="text-sm text-zinc-500">No resources yet.</p>
                  ) : (
                    <ul className="space-y-3">
                      {items.map((r) => (
                        <li key={r.id} className="text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-sm font-medium text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                              {r.title}
                              <ExternalLink aria-hidden className="size-3" />
                              <span className="sr-only">(opens in a new tab)</span>
                            </a>
                            <Badge>{humanize(r.resourceType)}</Badge>
                          </div>
                          {r.description ? <p className="mt-0.5 text-zinc-600">{r.description}</p> : null}
                          {isAdmin ? (
                            <ResourceAdminActions
                              categories={categoryOptions}
                              resource={{
                                id: r.id,
                                title: r.title,
                                description: r.description,
                                url: r.url,
                                resourceType: r.resourceType,
                                categoryId: r.category.id,
                              }}
                            />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
