-- ============================================================================
-- Makerspace v3 DBMS Upgrade: Advanced Relational Schema, Procedures & Views
-- ============================================================================
USE makerspace;

-- 1. Student Karma Rating
ALTER TABLE Students
    ADD COLUMN Karma_Score INT NOT NULL DEFAULT 100;

-- 2. Normalized Skills Catalog (1NF/2NF/3NF Resolution)
CREATE TABLE IF NOT EXISTS Skills (
    Skill_ID INT PRIMARY KEY AUTO_INCREMENT,
    Skill_Name VARCHAR(100) UNIQUE NOT NULL,
    Category VARCHAR(50) NOT NULL DEFAULT 'Engineering'
);

-- Seed distinct skills from existing data
INSERT IGNORE INTO Skills (Skill_Name, Category)
SELECT DISTINCT TRIM(Primary_Skill), 'Software & Firmware' FROM Students WHERE Primary_Skill IS NOT NULL AND Primary_Skill <> ''
UNION
SELECT DISTINCT TRIM(Missing_Skill_Needed), 'Hardware & Systems' FROM Active_Projects WHERE Missing_Skill_Needed IS NOT NULL AND Missing_Skill_Needed <> '';

-- Categorize known skills
UPDATE Skills SET Category = 'Robotics & AI' WHERE Skill_Name IN ('ROS2', 'Computer Vision', 'Machine Learning', 'deep learning', 'OpenCV', 'self-driving');
UPDATE Skills SET Category = 'Hardware & Embedded' WHERE Skill_Name IN ('Embedded C', 'firmware', 'IoT', 'C++', 'CAD Design', 'mechanical design', '3D Printing');
UPDATE Skills SET Category = 'Web & Software' WHERE Skill_Name IN ('React', 'Vue', 'Node.js', 'Python');

-- 3. Student_Skills (Many-to-Many Bridge Table)
CREATE TABLE IF NOT EXISTS Student_Skills (
    Student_ID INT NOT NULL,
    Skill_ID INT NOT NULL,
    Proficiency ENUM('Beginner', 'Intermediate', 'Expert') NOT NULL DEFAULT 'Intermediate',
    PRIMARY KEY (Student_ID, Skill_ID),
    FOREIGN KEY (Student_ID) REFERENCES Students(Student_ID) ON DELETE CASCADE,
    FOREIGN KEY (Skill_ID) REFERENCES Skills(Skill_ID) ON DELETE CASCADE
);

-- Backfill from Students table
INSERT IGNORE INTO Student_Skills (Student_ID, Skill_ID, Proficiency)
SELECT s.Student_ID, k.Skill_ID, 'Expert'
FROM Students s
JOIN Skills k ON LOWER(TRIM(s.Primary_Skill)) = LOWER(TRIM(k.Skill_Name));

-- 4. Project_Skills (Many-to-Many Bridge Table)
CREATE TABLE IF NOT EXISTS Project_Skills (
    Project_ID INT NOT NULL,
    Skill_ID INT NOT NULL,
    Importance ENUM('Required', 'Nice-to-have') NOT NULL DEFAULT 'Required',
    PRIMARY KEY (Project_ID, Skill_ID),
    FOREIGN KEY (Project_ID) REFERENCES Active_Projects(Project_ID) ON DELETE CASCADE,
    FOREIGN KEY (Skill_ID) REFERENCES Skills(Skill_ID) ON DELETE CASCADE
);

-- Backfill from Active_Projects table
INSERT IGNORE INTO Project_Skills (Project_ID, Skill_ID, Importance)
SELECT p.Project_ID, k.Skill_ID, 'Required'
FROM Active_Projects p
JOIN Skills k ON LOWER(TRIM(p.Missing_Skill_Needed)) = LOWER(TRIM(k.Skill_Name));

-- 5. Project Bill of Materials (BOM) / Project Kits
CREATE TABLE IF NOT EXISTS Project_BOM (
    BOM_ID INT PRIMARY KEY AUTO_INCREMENT,
    Project_ID INT NOT NULL,
    Item_ID INT NOT NULL,
    Quantity_Required INT NOT NULL CHECK (Quantity_Required > 0),
    UNIQUE KEY (Project_ID, Item_ID),
    FOREIGN KEY (Project_ID) REFERENCES Active_Projects(Project_ID) ON DELETE CASCADE,
    FOREIGN KEY (Item_ID) REFERENCES Hardware_Vault(Item_ID) ON DELETE CASCADE
);

-- 6. Functions, Stored Procedures & Transaction Control
DELIMITER //

-- Function: Calculate how many days an unreturned checkout is overdue
DROP FUNCTION IF EXISTS fn_days_overdue //
CREATE FUNCTION fn_days_overdue(p_checkout_id INT) RETURNS INT
DETERMINISTIC
READS SQL DATA
BEGIN
    DECLARE v_days INT DEFAULT 0;
    SELECT GREATEST(DATEDIFF(CURDATE(), Due_Date), 0)
    INTO v_days
    FROM Checkouts
    WHERE Checkout_ID = p_checkout_id AND Return_Status = FALSE;
    RETURN IFNULL(v_days, 0);
END //

-- Stored Procedure: Production-grade checkout with ACID Transaction and Row-Level Locking
DROP PROCEDURE IF EXISTS sp_checkout_item //
CREATE PROCEDURE sp_checkout_item(
    IN p_student_id INT,
    IN p_item_id INT,
    IN p_quantity INT,
    IN p_due_date DATE,
    OUT p_checkout_id INT,
    OUT p_status_code INT,
    OUT p_message VARCHAR(255)
)
proc_label: BEGIN
    DECLARE v_curr_stock INT;
    DECLARE v_reserved INT DEFAULT 0;
    DECLARE v_free INT DEFAULT 0;
    DECLARE v_karma INT DEFAULT 100;
    DECLARE v_overdue_count INT DEFAULT 0;

    -- Error handler for unexpected SQL errors
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        SET p_status_code = 500;
        SET p_message = 'Database error occurred during checkout transaction.';
        SET p_checkout_id = 0;
    END;

    -- Input Validation
    IF p_quantity <= 0 THEN
        SET p_status_code = 400;
        SET p_message = 'Quantity must be at least 1.';
        SET p_checkout_id = 0;
        LEAVE proc_label;
    END IF;

    IF p_due_date < CURDATE() THEN
        SET p_status_code = 400;
        SET p_message = 'Due date cannot be in the past.';
        SET p_checkout_id = 0;
        LEAVE proc_label;
    END IF;

    START TRANSACTION;

    -- Check student standing (block checkout if student has 3+ overdue items or Karma < 40)
    SELECT Karma_Score INTO v_karma FROM Students WHERE Student_ID = p_student_id;
    SELECT COUNT(*) INTO v_overdue_count FROM Checkouts 
    WHERE Student_ID = p_student_id AND Return_Status = FALSE AND Due_Date < CURDATE();

    IF v_overdue_count >= 3 THEN
        ROLLBACK;
        SET p_status_code = 403;
        SET p_message = CONCAT('Checkout blocked: Student has ', v_overdue_count, ' overdue items. Return them first.');
        SET p_checkout_id = 0;
        LEAVE proc_label;
    END IF;

    IF v_karma < 40 THEN
        ROLLBACK;
        SET p_status_code = 403;
        SET p_message = CONCAT('Checkout blocked: Student Karma is critically low (', v_karma, '/100).');
        SET p_checkout_id = 0;
        LEAVE proc_label;
    END IF;

    -- Acquire pessimistic lock on the hardware row (Row-Level Locking)
    SELECT Current_Available INTO v_curr_stock
    FROM Hardware_Vault
    WHERE Item_ID = p_item_id
    FOR UPDATE;

    IF v_curr_stock IS NULL THEN
        ROLLBACK;
        SET p_status_code = 404;
        SET p_message = 'Hardware item not found.';
        SET p_checkout_id = 0;
        LEAVE proc_label;
    END IF;

    -- Calculate active reservations overlapping this window
    SELECT COALESCE(SUM(Quantity), 0) INTO v_reserved
    FROM Reservations
    WHERE Item_ID = p_item_id
      AND Status = 'ACTIVE'
      AND Start_Date <= p_due_date
      AND End_Date >= CURDATE();

    SET v_free = v_curr_stock - v_reserved;

    IF p_quantity > v_free THEN
        ROLLBACK;
        SET p_status_code = 400;
        IF v_reserved > 0 THEN
            SET p_message = CONCAT('Insufficient unreserved stock. Only ', GREATEST(v_free, 0), ' units available (', v_reserved, ' reserved).');
        ELSE
            SET p_message = CONCAT('Insufficient stock. Only ', v_curr_stock, ' available.');
        END IF;
        SET p_checkout_id = 0;
        LEAVE proc_label;
    END IF;

    -- Execute Insert (triggers before/after triggers handle stock deduction and audit log)
    INSERT INTO Checkouts (Student_ID, Item_ID, Quantity, Due_Date)
    VALUES (p_student_id, p_item_id, p_quantity, p_due_date);

    SET p_checkout_id = LAST_INSERT_ID();
    COMMIT;

    SET p_status_code = 201;
    SET p_message = 'Checkout completed successfully.';
END //

-- Stored Procedure: Return item with Karma reward/penalty update
DROP PROCEDURE IF EXISTS sp_return_item //
CREATE PROCEDURE sp_return_item(
    IN p_checkout_id INT,
    OUT p_status_code INT,
    OUT p_message VARCHAR(255)
)
proc_label: BEGIN
    DECLARE v_student_id INT;
    DECLARE v_days_late INT;
    DECLARE v_already_returned BOOLEAN;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        SET p_status_code = 500;
        SET p_message = 'Database error occurred during return transaction.';
    END;

    START TRANSACTION;

    SELECT Student_ID, Return_Status, GREATEST(DATEDIFF(CURDATE(), Due_Date), 0)
    INTO v_student_id, v_already_returned, v_days_late
    FROM Checkouts
    WHERE Checkout_ID = p_checkout_id
    FOR UPDATE;

    IF v_student_id IS NULL THEN
        ROLLBACK;
        SET p_status_code = 404;
        SET p_message = 'Checkout record not found.';
        LEAVE proc_label;
    END IF;

    IF v_already_returned = TRUE THEN
        ROLLBACK;
        SET p_status_code = 400;
        SET p_message = 'Item has already been returned.';
        LEAVE proc_label;
    END IF;

    -- Mark returned (Triggers will restore stock and log in Checkout_Log)
    UPDATE Checkouts
    SET Return_Status = TRUE, Return_Date = NOW()
    WHERE Checkout_ID = p_checkout_id;

    -- Karma update rule: on time (+3 karma), late (-5 karma per day late)
    IF v_days_late = 0 THEN
        UPDATE Students SET Karma_Score = LEAST(100, Karma_Score + 3) WHERE Student_ID = v_student_id;
        SET p_message = 'Item returned on time! (+3 Karma)';
    ELSE
        UPDATE Students SET Karma_Score = GREATEST(10, Karma_Score - (v_days_late * 5)) WHERE Student_ID = v_student_id;
        SET p_message = CONCAT('Item returned late by ', v_days_late, ' day(s). Penalty applied.');
    END IF;

    COMMIT;
    SET p_status_code = 200;
END //

DELIMITER ;

-- 7. Advanced Database Views
-- View: Comprehensive Overdue Tracking with Student Standing
CREATE OR REPLACE VIEW v_overdue_leaderboard AS
SELECT 
    c.Checkout_ID,
    s.Student_ID,
    s.Name AS Student_Name,
    s.Email,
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

-- View: Project Bill of Materials (BOM) Feasibility Matrix ("Can We Build This?")
CREATE OR REPLACE VIEW v_project_bom_feasibility AS
SELECT 
    p.Project_ID,
    p.Project_Name,
    s.Name AS Creator_Name,
    COUNT(b.Item_ID) AS Total_BOM_Items,
    -- Check if every single item requirement is satisfied by available stock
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

-- View: Normalized Skill Matchmaker View
CREATE OR REPLACE VIEW v_project_skill_recommendations AS
SELECT 
    p.Project_ID,
    p.Project_Name,
    k.Skill_Name AS Skill_Needed,
    ps.Importance,
    st.Student_ID AS Recommended_Student_ID,
    st.Name AS Recommended_Student,
    st.Karma_Score,
    sk.Proficiency AS Student_Proficiency
FROM Active_Projects p
JOIN Project_Skills ps ON p.Project_ID = ps.Project_ID
JOIN Skills k ON ps.Skill_ID = k.Skill_ID
JOIN Student_Skills sk ON sk.Skill_ID = k.Skill_ID
JOIN Students st ON sk.Student_ID = st.Student_ID
WHERE st.Availability_Status = TRUE AND st.Student_ID <> p.Creator_ID;

-- 8. Two-Stage Return Inspection & Defect Flagging Columns
ALTER TABLE Checkouts
    ADD COLUMN Inspection_Status ENUM('NONE','PENDING','APPROVED','DEFECTIVE') NOT NULL DEFAULT 'NONE',
    ADD COLUMN Condition_Notes VARCHAR(255) NULL,
    ADD COLUMN Return_Requested_At DATETIME NULL;

ALTER TABLE Checkout_Log
    MODIFY COLUMN Action ENUM('CHECKOUT','RETURN','RESOLVE','RETURN_REQUESTED','DEFECT_REPORTED') NOT NULL;
