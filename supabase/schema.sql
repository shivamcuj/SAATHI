-- ====================================================================
-- SAATHI v2: Task Execution & Delay Intelligence Database Schema
-- Compatible with Supabase PostgreSQL (Supports AI Training Telemetry)
-- ====================================================================

-- 1. Create Enums / Constants
CREATE TYPE task_priority AS ENUM ('Low', 'Medium', 'High', 'Urgent');
CREATE TYPE task_recurrence AS ENUM ('None', 'Daily', 'Weekly', 'Bi-weekly', 'Monthly');
CREATE TYPE task_delay_status AS ENUM ('Early', 'On Time', 'Delayed', 'Pending');
CREATE TYPE shift_reason_type AS ENUM (
    'None',
    'Dependency Block',
    'Scope Expansion',
    'Resource Reallocation',
    'Client Feedback Delay',
    'Technical Roadblock'
);

-- 2. Create Tasks Table with Built-in Generated Analytics
CREATE TABLE IF NOT EXISTS tasks (
    id VARCHAR(64) PRIMARY KEY,                             -- e.g. "TSK-00270"
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    task_name VARCHAR(500) NOT NULL,                        -- e.g. "Review Database Indexing #68"
    category VARCHAR(100) NOT NULL DEFAULT 'Software Engineering',
    priority VARCHAR(20) NOT NULL DEFAULT 'Medium',
    done BOOLEAN NOT NULL DEFAULT FALSE,
    progress INT NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    
    -- Date Timestamps
    task_creation_date DATE NOT NULL DEFAULT CURRENT_DATE,  -- YYYY-MM-DD
    due_date DATE NOT NULL,                                  -- Initial planned due date
    date_shifted DATE,                                       -- Date when deadline was postponed
    deadline DATE NOT NULL,                                  -- Active effective deadline (date_shifted OR due_date)
    date_completed DATE,                                     -- Actual completion date

    -- Recurrence
    repeated_task VARCHAR(50) NOT NULL DEFAULT 'None',
    is_repeated VARCHAR(10) GENERATED ALWAYS AS (
        CASE WHEN repeated_task != 'None' THEN 'Yes' ELSE 'No' END
    ) STORED,

    -- Shift Metrics
    is_shifted INT NOT NULL DEFAULT 0,                       -- 1 if shifted, 0 otherwise
    shift_count INT NOT NULL DEFAULT 0,                      -- Number of reschedules
    shift_days INT NOT NULL DEFAULT 0,                       -- Days postponed
    shift_reason VARCHAR(100) NOT NULL DEFAULT 'None',

    -- Checklist & Labels
    subtasks JSONB DEFAULT '[]'::jsonb,
    tags JSONB DEFAULT '[]'::jsonb,

    -- Generated Telemetry Columns (Exact match for AI Training Dataset)
    allocated_lead_days INT GENERATED ALWAYS AS (
        (due_date - task_creation_date)
    ) STORED,

    actual_duration_days INT GENERATED ALWAYS AS (
        CASE 
            WHEN date_completed IS NOT NULL THEN (date_completed - task_creation_date)
            ELSE NULL 
        END
    ) STORED,

    completion_difference_days INT GENERATED ALWAYS AS (
        CASE 
            WHEN date_completed IS NOT NULL THEN (date_completed - deadline)
            ELSE NULL 
        END
    ) STORED,

    is_delayed INT GENERATED ALWAYS AS (
        CASE 
            WHEN date_completed IS NOT NULL AND date_completed > deadline THEN 1
            ELSE 0 
        END
    ) STORED,

    delay_status VARCHAR(20) GENERATED ALWAYS AS (
        CASE
            WHEN date_completed IS NULL THEN 'Pending'
            WHEN date_completed < deadline THEN 'Early'
            WHEN date_completed = deadline THEN 'On Time'
            ELSE 'Delayed'
        END
    ) STORED,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Indexes for Rapid Filtering and ML Aggregations
CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_category ON tasks(category);
CREATE INDEX IF NOT EXISTS idx_tasks_deadline ON tasks(deadline);
CREATE INDEX IF NOT EXISTS idx_tasks_delay_status ON tasks(delay_status);
CREATE INDEX IF NOT EXISTS idx_tasks_shift_reason ON tasks(shift_reason);

-- 4. Row Level Security (RLS)
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own tasks"
    ON tasks FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own tasks"
    ON tasks FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own tasks"
    ON tasks FOR UPDATE
    USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own tasks"
    ON tasks FOR DELETE
    USING (auth.uid() = user_id);

-- 5. Helper View: Export Exact 22-Column Dataset
CREATE OR REPLACE VIEW v_task_analytics_dataset AS
SELECT 
    ROW_NUMBER() OVER (ORDER BY task_creation_date ASC, id ASC) AS "S.No",
    id AS "Task ID",
    task_creation_date AS "Task Creation Date",
    due_date AS "Due Date",
    date_shifted AS "Date Shifted",
    date_completed AS "Date Completed",
    repeated_task AS "Repeated Task",
    deadline AS "Deadline",
    date_completed AS "Actual Complete Date",
    priority AS "Priority",
    task_name AS "Task Name",
    category AS "Category",
    is_repeated AS "is_repeated",
    allocated_lead_days AS "allocated_lead_days",
    is_shifted AS "is_shifted",
    shift_count AS "shift_count",
    shift_days AS "shift_days",
    shift_reason AS "Shift Reason",
    completion_difference_days AS "completion_difference_days",
    actual_duration_days AS "actual_duration_days",
    is_delayed AS "is_delayed",
    delay_status AS "delay_status"
FROM tasks;
