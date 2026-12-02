# Makerspace DBMS Architecture: ER Model, Normalization & ACID Analysis

## 1. Executive Summary
This document provides the formal Database Management System (DBMS) specifications for the **Makerspace Management Platform**. The architecture is engineered to guarantee strict **ACID compliance**, eliminate race conditions during concurrent hardware checkouts, and model real-world academic makerspace relationships using **3rd Normal Form (3NF) and Boyce-Codd Normal Form (BCNF)**.

---

## 2. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    STUDENTS ||--o{ CHECKOUTS : borrows
    STUDENTS ||--o{ RESERVATIONS : books
    STUDENTS ||--o{ ACTIVE_PROJECTS : creates
    STUDENTS ||--o{ STUDENT_SKILLS : possesses
    STUDENTS ||--o{ NOTIFICATIONS : receives

    HARDWARE_VAULT ||--o{ CHECKOUTS : "item loaned"
    HARDWARE_VAULT ||--o{ RESERVATIONS : "reserved item"
    HARDWARE_VAULT ||--o{ STOCK_ALERTS : generates
    HARDWARE_VAULT ||--o{ PROJECT_BOM : "required in"

    SKILLS ||--o{ STUDENT_SKILLS : "categorizes"
    SKILLS ||--o{ PROJECT_SKILLS : "needed by"

    ACTIVE_PROJECTS ||--o{ PROJECT_SKILLS : requires
    ACTIVE_PROJECTS ||--o{ PROJECT_BOM : "bill of materials"

    CHECKOUTS ||--o{ CHECKOUT_LOG : audits

    STUDENTS {
        int Student_ID PK
        varchar Name
        varchar Email
        int Karma_Score
        boolean Availability_Status
    }

    SKILLS {
        int Skill_ID PK
        varchar Skill_Name
        varchar Category
    }

    STUDENT_SKILLS {
        int Student_ID PK,FK
        int Skill_ID PK,FK
        enum Proficiency
    }

    HARDWARE_VAULT {
        int Item_ID PK
        varchar Item_Name
        int Total_Stock
        int Current_Available
        enum Item_Type
        int Reorder_Point
    }

    ACTIVE_PROJECTS {
        int Project_ID PK
        varchar Project_Name
        int Creator_ID FK
    }

    PROJECT_SKILLS {
        int Project_ID PK,FK
        int Skill_ID PK,FK
        enum Importance
    }

    PROJECT_BOM {
        int BOM_ID PK
        int Project_ID FK
        int Item_ID FK
        int Quantity_Required
    }

    CHECKOUTS {
        int Checkout_ID PK
        int Student_ID FK
        int Item_ID FK
        int Quantity
        datetime Checkout_Date
        date Due_Date
        boolean Return_Status
        datetime Return_Date
        boolean Resolved
        enum Inspection_Status
        varchar Condition_Notes
        datetime Return_Requested_At
    }

    RESERVATIONS {
        int Reservation_ID PK
        int Student_ID FK
        int Item_ID FK
        int Quantity
        date Start_Date
        date End_Date
        enum Status
    }

    CHECKOUT_LOG {
        int Log_ID PK
        int Checkout_ID FK
        int Student_ID
        int Item_ID
        int Quantity
        enum Action
        datetime Logged_At
    }
```

---

## 3. Relational Schema & Functional Dependencies (FDs)

### 3.1 Relational Schemas
1. **`Students`**(`Student_ID`, `Name`, `Email`, `Karma_Score`, `Availability_Status`)
   - **Primary Key:** `Student_ID`
   - **Candidate Keys:** `{Student_ID}`, `{Email}`

2. **`Skills`**(`Skill_ID`, `Skill_Name`, `Category`)
   - **Primary Key:** `Skill_ID`
   - **Candidate Key:** `{Skill_Name}`

3. **`Student_Skills`**(`Student_ID`, `Skill_ID`, `Proficiency`)
   - **Primary Key:** `{Student_ID, Skill_ID}` (Composite Key)
   - **Foreign Keys:** `Student_ID` references `Students`, `Skill_ID` references `Skills`

4. **`Hardware_Vault`**(`Item_ID`, `Item_Name`, `Total_Stock`, `Current_Available`, `Item_Type`, `Reorder_Point`)
   - **Primary Key:** `Item_ID`

5. **`Active_Projects`**(`Project_ID`, `Project_Name`, `Creator_ID`)
   - **Primary Key:** `Project_ID`
   - **Foreign Key:** `Creator_ID` references `Students(Student_ID)`

6. **`Project_Skills`**(`Project_ID`, `Skill_ID`, `Importance`)
   - **Primary Key:** `{Project_ID, Skill_ID}` (Composite Key)
   - **Foreign Keys:** `Project_ID` references `Active_Projects`, `Skill_ID` references `Skills`

7. **`Project_BOM`**(`BOM_ID`, `Project_ID`, `Item_ID`, `Quantity_Required`)
   - **Primary Key:** `BOM_ID`
   - **Candidate Key:** `{Project_ID, Item_ID}`
   - **Foreign Keys:** `Project_ID` references `Active_Projects`, `Item_ID` references `Hardware_Vault`

8. **`Checkouts`**(`Checkout_ID`, `Student_ID`, `Item_ID`, `Quantity`, `Checkout_Date`, `Due_Date`, `Return_Status`, `Return_Date`, `Resolved`, `Inspection_Status`, `Condition_Notes`, `Return_Requested_At`)
   - **Primary Key:** `Checkout_ID`
   - **Foreign Keys:** `Student_ID` references `Students`, `Item_ID` references `Hardware_Vault`

9. **`Reservations`**(`Reservation_ID`, `Student_ID`, `Item_ID`, `Quantity`, `Start_Date`, `End_Date`, `Status`)
   - **Primary Key:** `Reservation_ID`
   - **Foreign Keys:** `Student_ID` references `Students`, `Item_ID` references `Hardware_Vault`

10. **`Checkout_Log`**(`Log_ID`, `Checkout_ID`, `Student_ID`, `Item_ID`, `Quantity`, `Action`, `Logged_At`)
    - **Primary Key:** `Log_ID`
    - **Foreign Key:** `Checkout_ID` references `Checkouts`

---

## 4. Normalization Analysis (Step-by-Step Proof)

### 4.1 First Normal Form (1NF)
* **Definition:** A relation is in 1NF if all attribute values are atomic and there are no repeating groups.
* **Initial Flaw in Prototype:** Previously, students had a single string `Primary_Skill = "React, Node.js, C++"` or projects had a comma-delimited list of parts needed.
* **Resolution:** 
  - Decomposed multi-valued skills into the separate relation `Skills` and bridge relations `Student_Skills` and `Project_Skills`.
  - Every column contains scalar, atomic domains (integers, strings, booleans, timestamps).
  - Hence, the schema satisfies **1NF**.

### 4.2 Second Normal Form (2NF)
* **Definition:** A relation is in 2NF if it is in 1NF and every non-prime attribute is fully functionally dependent on the entire primary key (no partial functional dependencies).
* **Evaluation of Composite Keys:**
  - **`Student_Skills`:** Primary Key = `{Student_ID, Skill_ID}`.
    - Functional Dependency: `{Student_ID, Skill_ID} -> Proficiency`.
    - `Proficiency` cannot be determined by `Student_ID` alone or `Skill_ID` alone.
  - **`Project_Skills`:** Primary Key = `{Project_ID, Skill_ID}`.
    - Functional Dependency: `{Project_ID, Skill_ID} -> Importance`.
  - **`Project_BOM`:** Candidate Key = `{Project_ID, Item_ID}`.
    - Functional Dependency: `{Project_ID, Item_ID} -> Quantity_Required`.
  - In all relations with composite candidate keys, non-prime attributes depend on the **entire** candidate key.
  - Hence, the schema satisfies **2NF**.

### 4.3 Third Normal Form (3NF)
* **Definition:** A relation is in 3NF if it is in 2NF and there are no transitive functional dependencies (for every non-trivial FD $X \to Y$, either $X$ is a superkey, or $Y$ is a prime attribute).
* **Proof:**
  - In `Checkouts`: `Checkout_ID` is the superkey. Attributes like student name, item stock, or category are **not** duplicated here (which would create $Checkout\_ID \to Student\_ID \to Student\_Name$). Instead, joins are used at query time.
  - In `Hardware_Vault`: `Item_ID` determines all attributes (`Item_Name, Total_Stock, Current_Available, Item_Type, Reorder_Point`). None of the non-prime attributes determine each other.
  - In `Students`: `Student_ID` is the superkey. `Email` is also unique. No transitive chains exist.
  - Hence, the schema strictly satisfies **3NF**.

### 4.4 Boyce-Codd Normal Form (BCNF)
* **Definition:** A relation is in BCNF if for every functional dependency $X \to Y$, $X$ is a superkey.
* **Proof:**
  - In all 10 normalized tables, the left-hand side of every non-trivial functional dependency is a superkey.
  - Hence, the entire database satisfies **BCNF**.

---

## 5. ACID Transaction Control & Concurrency

### 5.1 The Concurrency Race Condition (Double-Booking Problem)
In a high-traffic makerspace, two students might request the last available `Jetson Nano` ($Current\_Available = 1$) at the exact same millisecond:

```mermaid
sequenceDiagram
    autonumber
    actor Alice
    participant AppServer as Node.js App
    participant DB as MySQL Engine
    actor Bob

    Alice->>AppServer: Checkout Jetson Nano (Qty: 1)
    Bob->>AppServer: Checkout Jetson Nano (Qty: 1)
    AppServer->>DB: Read Stock for Alice (Returns: 1)
    AppServer->>DB: Read Stock for Bob (Returns: 1)
    Note over DB: RACE CONDITION WITHOUT FOR UPDATE!
    AppServer->>DB: Deduct Stock for Alice (Stock = 0)
    AppServer->>DB: Deduct Stock for Bob (Stock = -1 Error!)
```

### 5.2 Our Stored Procedure Solution: Pessimistic Row-Level Locking (`FOR UPDATE`)
We encapsulated checkout execution inside the stored procedure `sp_checkout_item`:

```sql
-- Acquire pessimistic lock on the hardware row
SELECT Current_Available INTO v_curr_stock
FROM Hardware_Vault
WHERE Item_ID = p_item_id
FOR UPDATE;
```

* **Locking Mechanism:** `FOR UPDATE` applies an **Exclusive Lock ($X$-Lock)** on the target row in InnoDB.
* **Execution Flow:** 
  1. Transaction 1 executes `SELECT ... FOR UPDATE` and acquires the lock.
  2. Transaction 2 attempting the same select is forced into a waiting queue until Transaction 1 issues `COMMIT` or `ROLLBACK`.
  3. By the time Transaction 2 executes, $Current\_Available$ has updated to `0`, causing the procedure to gracefully roll back and return status code `400`.
  4. Negative inventory ($Current\_Available < 0$) is mathematically impossible.

---

## 6. Stored Procedures, Functions & Triggers Catalog

| Name | Type | Purpose |
|---|---|---|
| `sp_checkout_item` | Stored Procedure | Atomic checkout with ACID transaction, row-level lock, reservation check, and student Karma validation (`Karma >= 40` and `< 3` overdue items). |
| `sp_return_item` | Stored Procedure | Processes approved returns, triggers stock replenishment, computes days late, and awards (`+3`) or deducts (`-5/day`) student Karma. |
| `fn_days_overdue` | Stored Function | Calculates late duration: $\max(CURDATE() - Due\_Date, 0)$ for unreturned items. |
| `before_checkout_insert` | Trigger | In-database firewall trigger enforcing $Current\_Available \ge Quantity$. |
| `after_checkout_insert_update_stock` | Trigger | Auto-deducts $Current\_Available$ upon successful checkout insertion. |
| `after_checkout_return` | Trigger | Auto-replenishes $Current\_Available$ and logs `RETURN` / `RESOLVE` to `Checkout_Log`. |
| `after_vault_low_stock` | Trigger | Automatically generates a row in `Stock_Alerts` when stock falls $\le Reorder\_Point$. |

> **Two-Stage Return Inspection Workflow:** Students click **Apply for Return** (`Inspection_Status = 'PENDING'`, logging `RETURN_REQUESTED`), leaving `Current_Available` unchanged until the lab administrator physically inspects the hardware and selects either **Approve Return** (calls `sp_return_item`) or **Flag Defect** (sets `DEFECTIVE`, quarantines stock, deducts `-15` Karma, and logs `DEFECT_REPORTED`).

---

## 7. Advanced Database Views

### 7.1 `v_project_bom_feasibility` (Bill of Materials Division Query)
Answers the relational question: *"Can this project be built right now with currently available inventory?"*
```sql
CREATE OR REPLACE VIEW v_project_bom_feasibility AS
SELECT 
    p.Project_ID,
    p.Project_Name,
    s.Name AS Creator_Name,
    COUNT(b.Item_ID) AS Total_BOM_Items,
    SUM(CASE WHEN h.Current_Available >= b.Quantity_Required THEN 1 ELSE 0 END) AS Available_BOM_Items,
    CASE 
        WHEN COUNT(b.Item_ID) = 0 THEN 'NO_BOM_DEFINED'
        WHEN SUM(CASE WHEN h.Current_Available >= b.Quantity_Required THEN 1 ELSE 0 END) = COUNT(b.Item_ID) THEN 'READY_TO_BUILD'
        ELSE 'PARTS_SHORTAGE'
    END AS Build_Readiness
FROM Active_Projects p
LEFT JOIN Students s ON p.Creator_ID = s.Student_ID
LEFT JOIN Project_BOM b ON p.Project_ID = b.Project_ID
LEFT JOIN Hardware_Vault h ON b.Item_ID = h.Item_ID
GROUP BY p.Project_ID, p.Project_Name, s.Name;
```

### 7.2 `v_overdue_leaderboard` (Late Return Analytics)
Combines `fn_days_overdue` and students' Karma standing into an urgency-ranked matrix:
```sql
CREATE OR REPLACE VIEW v_overdue_leaderboard AS
SELECT 
    c.Checkout_ID,
    s.Student_ID,
    s.Name AS Student_Name,
    s.Karma_Score,
    h.Item_Name,
    c.Quantity,
    c.Due_Date,
    DATEDIFF(CURDATE(), c.Due_Date) AS Days_Overdue,
    CASE 
        WHEN DATEDIFF(CURDATE(), c.Due_Date) > 7 THEN 'CRITICAL'
        WHEN DATEDIFF(CURDATE(), c.Due_Date) > 3 THEN 'HIGH'
        ELSE 'STANDARD'
    END AS Urgency_Level
FROM Checkouts c
JOIN Students s ON c.Student_ID = s.Student_ID
JOIN Hardware_Vault h ON c.Item_ID = h.Item_ID
WHERE c.Return_Status = FALSE AND c.Resolved = FALSE AND c.Due_Date < CURDATE();
```
