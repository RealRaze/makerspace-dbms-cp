USE makerspace;

ALTER TABLE Checkouts ADD COLUMN Quantity INT NOT NULL DEFAULT 1;

DROP TRIGGER IF EXISTS after_checkout_insert;
DROP TRIGGER IF EXISTS after_checkout_insert_update_stock;
DROP TRIGGER IF EXISTS after_checkout_return;

DELIMITER //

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

CREATE TRIGGER after_checkout_insert_update_stock
AFTER INSERT ON Checkouts
FOR EACH ROW
BEGIN
    UPDATE Hardware_Vault 
    SET Current_Available = Current_Available - NEW.Quantity 
    WHERE Item_ID = NEW.Item_ID;
END //

CREATE TRIGGER after_checkout_return
AFTER UPDATE ON Checkouts
FOR EACH ROW
BEGIN
    IF NEW.Return_Status = TRUE AND OLD.Return_Status = FALSE THEN
        UPDATE Hardware_Vault 
        SET Current_Available = Current_Available + NEW.Quantity 
        WHERE Item_ID = NEW.Item_ID;
        
        -- Cap at Total_Stock just in case
        UPDATE Hardware_Vault 
        SET Current_Available = Total_Stock 
        WHERE Item_ID = NEW.Item_ID AND Current_Available > Total_Stock;
    END IF;
END //

DELIMITER ;
