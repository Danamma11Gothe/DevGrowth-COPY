"use client";

import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { ToggleSection } from "@/components/ui/toggle-section";
import { ProjectForm } from "@/components/features/projects/project-form";

/** Admin: "New project" button that opens the form; on success go to the new project. */
export function NewProjectPanel({ basePath }: { basePath: string }) {
  const router = useRouter();
  return (
    <ToggleSection label="New project" variant="primary">
      <Card>
        <CardContent>
          <ProjectForm onSuccess={(project) => router.push(`${basePath}/projects/${project.id}`)} />
        </CardContent>
      </Card>
    </ToggleSection>
  );
}
