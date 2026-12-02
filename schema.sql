-- Makerspace full schema (v3 - Complete BCNF, ACID, Triggers, Stored Procedures, Views & Return Inspection).
-- WARNING: drops and recreates ONLY the `makerspace` database.
--   mysql -u root < schema.sql
-- Existing installs that already have data should use migrate_v2.sql then migrate_v3_dbms.sql instead.
DROP DATABASE IF EXISTS makerspace;
CREATE DATABASE makerspace;
USE makerspace;

-- ---------- Core & BCNF Normalized Tables ----------
CREATE TABLE Students (
    Student_ID INT PRIMARY KEY AUTO_INCREMENT,
    Name VARCHAR(100) NOT NULL,
    Primary_Skill VARCHAR(100) NOT NULL,
    Availability_Status BOOLEAN DEFAULT TRUE,
    Email VARCHAR(150) NULL,
    Karma_Score INT NOT NULL DEFAULT 100
);

CREATE TABLE Hardware_Vault (
    Item_ID INT PRIMARY KEY AUTO_INCREMENT,
    Item_Name VARCHAR(100) NOT NULL,
    Total_Stock INT NOT NULL CHECK (Total_Stock >= 0),
    Current_Available INT NOT NULL CHECK (Current_Available >= 0),
    Item_Type ENUM('hardware','consumable') NOT NULL DEFAULT 'hardware',
    Reorder_Point INT NOT NULL DEFAULT 0
);

CREATE TABLE Active_Projects (
    Project_ID INT PRIMARY KEY AUTO_INCREMENT,
    Project_Name VARCHAR(150) NOT NULL,
    Missing_Skill_Needed VARCHAR(100) NOT NULL,
    Creator_ID INT,
    FOREIGN KEY (Creator_ID) REFERENCES Students(Student_ID)
);

CREATE TABLE Checkouts (
    Checkout_ID INT PRIMARY KEY AUTO_INCREMENT,
    Student_ID INT,
    Item_ID INT,
    Quantity INT NOT NULL DEFAULT 1,
    Checkout_Date DATETIME DEFAULT CURRENT_TIMESTAMP,
    Due_Date DATE NOT NULL,
    Return_Status BOOLEAN DEFAULT FALSE,
    Return_Date DATETIME NULL,
    Resolved BOOLEAN NOT NULL DEFAULT FALSE,
    Inspection_Status ENUM('NONE','PENDING','APPROVED','DEFECTIVE') NOT NULL DEFAULT 'NONE',
    Condition_Notes VARCHAR(255) NULL,
    Return_Requested_At DATETIME NULL,
    FOREIGN KEY (Student_ID) REFERENCES Students(Student_ID),
    FOREIGN KEY (Item_ID) REFERENCES Hardware_Vault(Item_ID)
);

CREATE TABLE Checkout_Log (
    Log_ID INT PRIMARY KEY AUTO_INCREMENT,
    Checkout_ID INT NOT NULL,
    Student_ID INT,
    Item_ID INT,
    Quantity INT NOT NULL DEFAULT 1,
    Action ENUM('CHECKOUT','RETURN','RESOLVE','RETURN_REQUESTED','DEFECT_REPORTED') NOT NULL,
    Logged_At DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX (Checkout_ID), INDEX (Logged_At)
);

CREATE TABLE Stock_Alerts (
    Alert_ID INT PRIMARY KEY AUTO_INCREMENT,
    Item_ID INT NOT NULL,
    Message VARCHAR(255) NOT NULL,
    Acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    Created_At DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Item_ID) REFERENCES Hardware_Vault(Item_ID) ON DELETE CASCADE
);

CREATE TABLE Reservations (
    Reservation_ID INT PRIMARY KEY AUTO_INCREMENT,
    Student_ID INT NOT NULL,
    Item_ID INT NOT NULL,
    Quantity INT NOT NULL CHECK (Quantity > 0),
    Start_Date DATE NOT NULL,
    End_Date DATE NOT NULL,
    Status ENUM('ACTIVE','CANCELLED','FULFILLED') NOT NULL DEFAULT 'ACTIVE',
    Created_At DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Student_ID) REFERENCES Students(Student_ID),
    FOREIGN KEY (Item_ID) REFERENCES Hardware_Vault(Item_ID),
    INDEX (Item_ID, Status, Start_Date, End_Date)
);

CREATE TABLE Notifications (
    Notif_ID INT PRIMARY KEY AUTO_INCREMENT,
    Student_ID INT NOT NULL,
    Checkout_ID INT NULL,
    Channel VARCHAR(20) NOT NULL DEFAULT 'email',
    Message VARCHAR(500) NOT NULL,
    Status ENUM('SENT','FAILED') NOT NULL DEFAULT 'SENT',
    Created_At DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Student_ID) REFERENCES Students(Student_ID)
);

-- 1NF/2NF/3NF/BCNF Normalized Skill & Bill-of-Materials Tables
CREATE TABLE Skills (
    Skill_ID INT PRIMARY KEY AUTO_INCREMENT,
    Skill_Name VARCHAR(100) UNIQUE NOT NULL,
    Category VARCHAR(50) NOT NULL DEFAULT 'Engineering'
);

CREATE TABLE Student_Skills (
    Student_ID INT NOT NULL,
    Skill_ID INT NOT NULL,
    Proficiency ENUM('Beginner', 'Intermediate', 'Expert') NOT NULL DEFAULT 'Intermediate',
    PRIMARY KEY (Student_ID, Skill_ID),
    FOREIGN KEY (Student_ID) REFERENCES Students(Student_ID) ON DELETE CASCADE,
    FOREIGN KEY (Skill_ID) REFERENCES Skills(Skill_ID) ON DELETE CASCADE
);

CREATE TABLE Project_Skills (
    Project_ID INT NOT NULL,
    Skill_ID INT NOT NULL,
    Importance ENUM('Required', 'Nice-to-have') NOT NULL DEFAULT 'Required',
    PRIMARY KEY (Project_ID, Skill_ID),
    FOREIGN KEY (Project_ID) REFERENCES Active_Projects(Project_ID) ON DELETE CASCADE,
    FOREIGN KEY (Skill_ID) REFERENCES Skills(Skill_ID) ON DELETE CASCADE
);

CREATE TABLE Project_BOM (
    BOM_ID INT PRIMARY KEY AUTO_INCREMENT,
    Project_ID INT NOT NULL,
    Item_ID INT NOT NULL,
    Quantity_Required INT NOT NULL CHECK (Quantity_Required > 0),
    UNIQUE KEY (Project_ID, Item_ID),
    FOREIGN KEY (Project_ID) REFERENCES Active_Projects(Project_ID) ON DELETE CASCADE,
    FOREIGN KEY (Item_ID) REFERENCES Hardware_Vault(Item_ID) ON DELETE CASCADE
);

-- ---------- Triggers ----------
DELIMITER //

-- Firewall: block a checkout that would make stock negative
CREATE TRIGGER before_checkout_insert
BEFORE INSERT ON Checkouts
FOR EACH ROW
BEGIN
    DECLARE current_stock INT;
    SELECT Current_Available INTO current_stock FROM Hardware_Vault WHERE Item_ID = NEW.Item_ID;
    IF current_stock < NEW.Quantity THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Error: Not enough stock.';
    END IF;
END //

-- Auto-deduct stock
CREATE TRIGGER after_checkout_insert_update_stock
AFTER INSERT ON Checkouts
FOR EACH ROW
BEGIN
    UPDATE Hardware_Vault
    SET Current_Available = Current_Available - NEW.Quantity
    WHERE Item_ID = NEW.Item_ID;
END //

-- Audit log on checkout
CREATE TRIGGER after_checkout_log_insert
AFTER INSERT ON Checkouts
FOR EACH ROW
BEGIN
    INSERT INTO Checkout_Log (Checkout_ID, Student_ID, Item_ID, Quantity, Action)
    VALUES (NEW.Checkout_ID, NEW.Student_ID, NEW.Item_ID, NEW.Quantity, 'CHECKOUT');
END //

-- Return: restore stock (capped at Total_Stock) and log RETURN / RESOLVE
CREATE TRIGGER after_checkout_return
AFTER UPDATE ON Checkouts
FOR EACH ROW
BEGIN
    IF NEW.Return_Status = TRUE AND OLD.Return_Status = FALSE THEN
        UPDATE Hardware_Vault
        SET Current_Available = LEAST(Total_Stock, Current_Available + NEW.Quantity)
        WHERE Item_ID = NEW.Item_ID;

        INSERT INTO Checkout_Log (Checkout_ID, Student_ID, Item_ID, Quantity, Action)
        VALUES (NEW.Checkout_ID, NEW.Student_ID, NEW.Item_ID, NEW.Quantity, 'RETURN');
    END IF;

    IF NEW.Resolved = TRUE AND OLD.Resolved = FALSE THEN
        INSERT INTO Checkout_Log (Checkout_ID, Student_ID, Item_ID, Quantity, Action)
        VALUES (NEW.Checkout_ID, NEW.Student_ID, NEW.Item_ID, NEW.Quantity, 'RESOLVE');
    END IF;
END //

-- Low-stock alert: fires once when an item drops to/below its reorder point
CREATE TRIGGER after_vault_low_stock
AFTER UPDATE ON Hardware_Vault
FOR EACH ROW
BEGIN
    IF NEW.Reorder_Point > 0
       AND NEW.Current_Available <= NEW.Reorder_Point
       AND OLD.Current_Available > NEW.Reorder_Point THEN
        INSERT INTO Stock_Alerts (Item_ID, Message)
        VALUES (NEW.Item_ID, CONCAT(NEW.Item_Name, ' is low: ', NEW.Current_Available, ' left (reorder point ', NEW.Reorder_Point, ')'));
    END IF;
END //

-- ---------- Stored Functions & Procedures (ACID + Row Locking) ----------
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

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        SET p_status_code = 500;
        SET p_message = 'Database error occurred during checkout transaction.';
        SET p_checkout_id = 0;
    END;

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

    -- Pessimistic row-level lock to prevent race conditions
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

    INSERT INTO Checkouts (Student_ID, Item_ID, Quantity, Due_Date)
    VALUES (p_student_id, p_item_id, p_quantity, p_due_date);

    SET p_checkout_id = LAST_INSERT_ID();
    COMMIT;

    SET p_status_code = 201;
    SET p_message = 'Checkout completed successfully.';
END //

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

    UPDATE Checkouts
    SET Return_Status = TRUE, Return_Date = NOW()
    WHERE Checkout_ID = p_checkout_id;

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

-- ---------- Analytical Views ----------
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

-- ---------- Starter Seed Data (run `node seed.js` + `node seed_demo.js` for large dataset) ----------
INSERT INTO Students (Name, Primary_Skill, Availability_Status, Email) VALUES
('Alice Johnson', 'React', TRUE, 'alice.johnson@university.edu'),
('Bob Smith', 'Embedded C', TRUE, 'bob.smith@university.edu'),
('Charlie Davis', 'ROS2', FALSE, 'charlie.davis@university.edu'),
('Diana Prince', 'Computer Vision', TRUE, 'diana.prince@university.edu'),
('Evan Wright', 'Python', TRUE, 'evan.wright@university.edu');

INSERT INTO Hardware_Vault (Item_Name, Total_Stock, Current_Available, Item_Type, Reorder_Point) VALUES
('Raspberry Pi 4', 10, 10, 'hardware', 0),
('Arduino Uno', 20, 20, 'hardware', 0),
('RPLiDAR A1', 5, 5, 'hardware', 0),
('MG996R Servo', 50, 50, 'hardware', 0),
('Jetson Nano', 3, 3, 'hardware', 0),
('Jumper Wires (pack)', 40, 40, 'consumable', 12);

INSERT INTO Active_Projects (Project_Name, Missing_Skill_Needed, Creator_ID) VALUES
('Autonomous Rover', 'Computer Vision', 3),
('Smart Greenhouse', 'Embedded C', 1);

INSERT INTO Skills (Skill_Name, Category) VALUES
('React', 'Web & Software'),
('Embedded C', 'Hardware & Embedded'),
('ROS2', 'Robotics & AI'),
('Computer Vision', 'Robotics & AI'),
('Python', 'Web & Software');

INSERT INTO Student_Skills (Student_ID, Skill_ID, Proficiency)
SELECT s.Student_ID, k.Skill_ID, 'Expert'
FROM Students s JOIN Skills k ON LOWER(TRIM(s.Primary_Skill)) = LOWER(TRIM(k.Skill_Name));

INSERT INTO Project_Skills (Project_ID, Skill_ID, Importance)
SELECT p.Project_ID, k.Skill_ID, 'Required'
FROM Active_Projects p JOIN Skills k ON LOWER(TRIM(p.Missing_Skill_Needed)) = LOWER(TRIM(k.Skill_Name));

INSERT INTO Project_BOM (Project_ID, Item_ID, Quantity_Required) VALUES
(1, 3, 1),
(1, 4, 4),
(1, 5, 1),
(2, 2, 1),
(2, 4, 2),
(2, 6, 1);
