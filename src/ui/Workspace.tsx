import { useView } from '../store/view';
import { CalendarView } from './CalendarView';
import { DashboardView } from './DashboardView';
import { LogView } from './LogView';
import { PlanView } from './PlanView';
import { RecordDialog } from './RecordDialogs';
import { ReportDialog } from './ReportDialog';
import { DocsView } from './DocsView';
import { ExpensesView } from './ExpensesView';
import { TeamView } from './TeamView';
import { RemindersView } from './RemindersView';
import { Sidebar } from './Sidebar';
import { ItemMenu } from './ItemMenu';
import { ActiveFilters } from './ActiveFilters';
import { DragGhost } from './PersonDrag';
import { ReminderDialog } from './ReminderDialog';
import { TaskDialog } from './TaskDialog';
import { TasksView } from './TasksView';
import { Toolbar } from './Toolbar';

/** Espacio de trabajo de un proyecto: barra superior, panel de vistas y la vista elegida. */
export function Workspace() {
  const view = useView((s) => s.view);
  return (
    <div className="app">
      <Toolbar />
      <div className="workspace">
        <Sidebar />
        <main className="main">
          <ActiveFilters />
          {view === 'dashboard' ? <DashboardView />
            : view === 'tasks' ? <TasksView />
            : view === 'plan' ? <PlanView />
            : view === 'log' ? <LogView />
            : view === 'calendar' ? <CalendarView />
              : view === 'reminders' ? <RemindersView />
                : view === 'expenses' ? <ExpensesView />
                  : view === 'docs' ? <DocsView />
                    : <TeamView />}
        </main>
      </div>
      <TaskDialog />
      <ReminderDialog />
      <RecordDialog />
      <ReportDialog />
      <ItemMenu />
      <DragGhost />
    </div>
  );
}
