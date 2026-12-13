import { constants } from "node:fs";
import { copyFile } from "node:fs/promises";

try {
  await copyFile(".env.example", ".env", constants.COPYFILE_EXCL);
  console.log("Created .env.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Using the existing .env.");
}
