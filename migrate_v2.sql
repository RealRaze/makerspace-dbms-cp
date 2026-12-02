-- Makerspace v2 migration: run ONCE against the existing `makerspace` database.
--   mysql -u root < migrate_v2.sql
-- Only touches the `makerspace` schema. Existing data is preserved.
USE makerspace;

-- ---------- Column additions ----------
ALTER TABLE Students
    ADD COLUMN Email VARCHAR(150) NULL;
UPDATE Students SET Email = CONCAT(LOWER(REPLACE(Name, ' ', '.')), '@university.edu') WHERE Email IS NULL;

ALTER TABLE Hardware_Vault
    ADD COLUMN Item_Type ENUM('hardware','consumable') NOT NULL DEFAULT 'hardware',
    ADD COLUMN Reorder_Point INT NOT NULL DEFAULT 0;

ALTER TABLE Checkouts
    ADD COLUMN Resolved BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN Return_Date DATETIME NULL;

-- Treat typical small parts as consumables with a reorder point (30% of stock, min 5)
UPDATE Hardware_Vault
SET Item_Type = 'consumable',
    Reorder_Point = GREATEST(5, CEIL(Total_Stock * 0.30))
WHERE Item_Name REGEXP 'resistor|capacitor|led|jumper|wire|filament|solder|header|breadboard|screw|fuse|diode|transistor|button|switch|connector|cable|tape|battery';

-- ---------- New tables ----------
CREATE TABLE IF NOT EXISTS Checkout_Log (
    Log_ID INT PRIMARY KEY AUTO_INCREMENT,
    Checkout_ID INT NOT NULL,
    Student_ID INT,
    Item_ID INT,
    Quantity INT NOT NULL DEFAULT 1,
    Action ENUM('CHECKOUT','RETURN','RESOLVE') NOT NULL,
    Logged_At DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX (Checkout_ID), INDEX (Logged_At)
);

CREATE TABLE IF NOT EXISTS Stock_Alerts (
    Alert_ID INT PRIMARY KEY AUTO_INCREMENT,
    Item_ID INT NOT NULL,
    Message VARCHAR(255) NOT NULL,
    Acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    Created_At DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Item_ID) REFERENCES Hardware_Vault(Item_ID) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Reservations (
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

CREATE TABLE IF NOT EXISTS Notifications (
    Notif_ID INT PRIMARY KEY AUTO_INCREMENT,
    Student_ID INT NOT NULL,
    Checkout_ID INT NULL,
    Channel VARCHAR(20) NOT NULL DEFAULT 'email',
    Message VARCHAR(500) NOT NULL,
    Status ENUM('SENT','FAILED') NOT NULL DEFAULT 'SENT',
    Created_At DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Student_ID) REFERENCES Students(Student_ID)
);

-- ---------- Triggers ----------
DROP TRIGGER IF EXISTS after_checkout_return;
DROP TRIGGER IF EXISTS after_checkout_log_insert;
DROP TRIGGER IF EXISTS after_vault_low_stock;

DELIMITER //

-- Audit: every checkout is logged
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

DELIMITER ;
