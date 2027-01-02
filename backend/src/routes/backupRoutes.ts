import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { ENV } from '../config/env';
import { requireRoles } from '../middleware/auth';
import { expensiveRateLimiter } from '../middleware/rateLimit';
import {
  BACKUP_CSV_ENTITIES,
  type BackupCsvEntity,
  createZipBuffer,
  getBackupStatus,
  getLanApiUrls,
  getStoreBackupDirs,
  runStoreBackup
} from '../services/backupService';

const router = Router();
const VALID_ENTITIES = new Set<string>(BACKUP_CSV_ENTITIES);

router.get('/status', requireRoles(['OWNER', 'MANAGER']), async (req, res, next) => {
  try {
    const status = await getBackupStatus(req.storeId);
    res.json({
      success: true,
      data: {
        ...status,
        lanApiUrls: getLanApiUrls(ENV.port)
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/run',
  requireRoles(['OWNER', 'MANAGER']),
  expensiveRateLimiter,
  async (req, res, next) => {
    try {
      const status = await runStoreBackup(req.storeId, 'manual-backup', true);
      res.json({
        success: true,
        message: 'Excel (.xlsx) and CSV backup updated successfully',
        data: {
          ...status,
          lanApiUrls: getLanApiUrls(ENV.port)
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/download/xlsx',
  requireRoles(['OWNER', 'MANAGER']),
  expensiveRateLimiter,
  async (req, res, next) => {
    try {
      await runStoreBackup(req.storeId, 'download-xlsx', false);
      const dirs = getStoreBackupDirs(req.storeId);
      const data = fs.readFileSync(dirs.xlsxPath);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="VyapaarFlow-Backup-${stamp}.xlsx"`
      );
      res.send(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/download/csv-bundle',
  requireRoles(['OWNER', 'MANAGER']),
  expensiveRateLimiter,
  async (req, res, next) => {
    try {
      await runStoreBackup(req.storeId, 'download-csv-bundle', false);
      const dirs = getStoreBackupDirs(req.storeId);
      const entries = BACKUP_CSV_ENTITIES.map((entity) => ({
        name: `${entity}.csv`,
        data: fs.readFileSync(path.join(dirs.csvDir, `${entity}.csv`))
      }));
      const zipBuf = createZipBuffer(entries);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="VyapaarFlow-CSV-Backup-${stamp}.zip"`
      );
      res.send(zipBuf);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/download/csv/:entity',
  requireRoles(['OWNER', 'MANAGER']),
  expensiveRateLimiter,
  async (req, res, next) => {
    try {
      const entity = String(req.params.entity || '');
      if (!VALID_ENTITIES.has(entity)) {
        res.status(400).json({ success: false, message: 'Invalid backup CSV entity' });
        return;
      }
      await runStoreBackup(req.storeId, `download-csv:${entity}`, false);
      const dirs = getStoreBackupDirs(req.storeId);
      const filePath = path.join(dirs.csvDir, `${entity as BackupCsvEntity}.csv`);
      const data = fs.readFileSync(filePath);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="VyapaarFlow-${entity}-${stamp}.csv"`
      );
      res.send(data);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
