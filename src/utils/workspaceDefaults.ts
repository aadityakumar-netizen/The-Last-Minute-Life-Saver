import type { WorkspaceData } from "./workspaceSchema";
import type { Task, Habit, SmartReminder } from "../types";

export function workspaceDefaults(): WorkspaceData {
    const tomorrowString = new Date(Date.now() + 86450000).toISOString().slice(0, 16);
    const todayLaterString = new Date(Date.now() + 18000000).toISOString().slice(0, 16);
    
    const defaultTasks: Task[] = [
      {
        id: "def_1",
        title: "Urgent Lab Report Submission",
        dueDate: todayLaterString,
        importance: "high",
        estimatedTime: 120,
        completed: false,
        notes: "Need to structure discussion section and upload PDF to submission portal. Portal locks at exact time. Don't fall behind!",
        category: "assignment"
      },
      {
        id: "def_2",
        title: "Overdue Electricity & Server Bill",
        dueDate: tomorrowString,
        importance: "high",
        estimatedTime: 25,
        completed: false,
        notes: "Need to login online, copy payment confirmation code, and verify billing address details to avoid shutoff.",
        category: "bill"
      },
      {
        id: "def_3",
        title: "Prep Portfolio for Contract Pitch",
        dueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16),
        importance: "normal",
        estimatedTime: 90,
        completed: false,
        notes: "Tidy up project slides and double check presentation deck link.",
        category: "interview"
      }
    ];

    const defaultHabits: Habit[] = [
      {
        id: "def_habit_1",
        title: "The 30-Minute Focus Sprint",
        frequency: "daily",
        completedDates: [],
        streak: 0,
        category: "study",
        aiCoachingTip: "Commit to single-tasking for 30 minutes with zero notifications. This triggers psychological momentum."
      },
      {
        id: "def_habit_2",
        title: "Personal Spatial De-clutter",
        frequency: "daily",
        completedDates: [],
        streak: 2,
        category: "organization",
        aiCoachingTip: "Spend 2 minutes clearing your primary vision workspace before a task. Reduces visual attention dilution."
      }
    ];

    const initialReminders: SmartReminder[] = [
      {
        id: "rem_1",
        title: "Acute Deadline Proximity Warn",
        message: "Urgent Lab Report Submission is due in less than 5 hours. Lumina predicts a 90% risk of rush anxiety. Trigger Rescue Mode now!",
        type: "warning",
        timestamp: "Just Now",
        isRead: false,
        actionLabel: "Enter Rescue Mode"
      },
      {
        id: "rem_2",
        title: "Consistent Shield Reminder",
        message: "Keep your 2-day desk de-clutter streak alive. Clean spaces anchor focused minds.",
        type: "nudge",
        timestamp: "2 Hours Ago",
        isRead: false,
        actionLabel: "Clear Desk"
      }
    ];

    return { tasks: defaultTasks, habits: defaultHabits, timeBlocks: [], reminders: initialReminders };
}
